// ============================================================
// LIFELINE — COMPLETE WHATSAPP BOT (clever-worker/index.ts)
// Updated: DigiLocker-first flow, Verified/Unverified tiering,
//          Camp Register photo upload (Sanghatan), YES opt-in,
//          Donor Gender + 3-month (Male) / 4-month (Female) cooldown,
//          Urgency-based donor alert cooldown (Emergency 0h / Urgent 2h / Normal 4h),
//          Multilingual plain SMS fallback for Voice IVR donors (en/hi/mr),
//          WhatsApp 10-row list limit fix,
//          Prescription Photo + 6-Digit OTP Verification,
//          Requester-only single-use LIFELINE_REQ_QR + WA scan,
//          Fix for donor_request_notifications upsert on Browse Requests accept,
//          & NGO / Hospital onboarding with admin approval
// ============================================================

const VERIFY_TOKEN = Deno.env.get("META_VERIFY_TOKEN") ?? "";
const ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const SUPABASE_URL = Deno.env.get("LIFELINE_SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("LIFELINE_SERVICE_ROLE_KEY") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const ESCALATION_CRON_SECRET = Deno.env.get("ESCALATION_CRON_SECRET") ?? "";
const QR_SIGNING_SECRET = Deno.env.get("QR_SIGNING_SECRET") ?? ESCALATION_CRON_SECRET;
const QR_DECODER_URL = Deno.env.get("QR_DECODER_URL") ?? "https://api.qrserver.com/v1/read-qr-code/";
const REQUEST_QR_TTL_HOURS = Number(Deno.env.get("REQUEST_QR_TTL_HOURS") ?? "24");
const SMS_PROVIDER_URL = Deno.env.get("SMS_PROVIDER_URL") ?? "";
const SMS_API_KEY = Deno.env.get("SMS_API_KEY") ?? "";
const IVR_NUMBER = Deno.env.get("IVR_NUMBER") ?? "+919529740548";
const API_VERSION = "v24.0";

const ADMIN_PHONES = (Deno.env.get("ADMIN_PHONES") ?? "")
  .split(",")
  .map((p) => p.replace(/[^0-9]/g, ""))
  .filter(Boolean);

const SESSION_TTL_HOURS = 24;
const MAX_ALERTS_PER_WAVE = 15;
const DONOR_COOLDOWN_HOURS = 4; // Normal urgency default
const DUPLICATE_WINDOW_HOURS = 3;
const ESCALATION_HOURS = 6;
const HOLD_MINUTES = 45;
const DONATION_COOLDOWN_DAYS_MALE = 90;    // 3 months
const DONATION_COOLDOWN_DAYS_FEMALE = 120; // 4 months
const REQUEST_OTP_EXPIRY_MINUTES = 10;

const MENU = `Welcome to LIFELINE ❤️\n\nChoose an option below.\n(Type HELP for support, QR for your info pass, SCAN QR to verify a donor QR, STOP to pause alerts, or DELETE MY DATA to remove your profile.)`;
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const COMPONENTS = ["Whole Blood", "Packed RBCs", "Platelets", "Plasma / FFP"];

const RBC_COMPATIBLE_DONORS: Record<string, string[]> = {
  "O-": ["O-"],
  "O+": ["O+", "O-"],
  "A-": ["A-", "O-"],
  "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "AB+": ["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
};

type Language = "en" | "hi" | "mr";

const LANGUAGE_TEXT: Record<Language, Record<string, string>> = {
  en: {},
  hi: {
    "Choose an option": "विकल्प चुनें",
    "LIFELINE services": "LIFELINE सेवाएँ",
    "Register as donor": "रक्तदाता पंजीकरण",
    "Find blood donors": "रक्तदाता खोजें",
    "Request blood": "रक्त मांग दर्ज करें",
    "View my requests": "मेरी मांगें",
    "Browse requests": "मांगें देखें / उत्तर दें",
    "Update availability": "उपलब्धता बदलें",
    "Register NGO/Hospital": "NGO / अस्पताल पंजीकरण",
    "Help and support": "सहायता",
    "Donor history": "दान इतिहास",
    "Upload camp register": "कैंप रजिस्टर अपलोड",
    "Scan QR": "QR स्कैन करें",
    "My donor QR": "मेरा डोनर QR",
    "Please select your language:": "कृपया अपनी भाषा चुनें:",
    "Reply MENU to return to the main menu.": "मुख्य मेनू पर लौटने के लिए MENU लिखें।",
    "Available": "उपलब्ध",
    "Unavailable": "अनुपलब्ध",
    "Accept": "स्वीकार करें",
    "Decline": "अस्वीकार करें",
    "Cancel": "रद्द करें",
    "Main menu": "मुख्य मेनू",
    "Your current process was cancelled.": "आपकी वर्तमान प्रक्रिया रद्द कर दी गई है।",
    "Your session was reset.": "आपका सत्र रीसेट कर दिया गया है।",
  },
  mr: {
    "Choose an option": "पर्याय निवडा",
    "LIFELINE services": "LIFELINE सेवा",
    "Register as donor": "रक्तदाता नोंदणी",
    "Find blood donors": "रक्तदाता शोधा",
    "Request blood": "रक्त मागणी नोंदवा",
    "View my requests": "माझ्या मागण्या",
    "Browse requests": "मागण्या पहा / प्रतिसाद",
    "Update availability": "उपलब्धता बदला",
    "Register NGO/Hospital": "NGO / रुग्णालय नोंदणी",
    "Help and support": "मदत",
    "Donor history": "दान इतिहास",
    "Upload camp register": "कॅम्प रजिस्टर अपलोड",
    "Scan QR": "QR स्कॅन करा",
    "My donor QR": "माझा डोनर QR",
    "Please select your language:": "कृपया आपली भाषा निवडा:",
    "Reply MENU to return to the main menu.": "मुख्य मेनूवर परतण्यासाठी MENU लिहा.",
    "Available": "उपलब्ध",
    "Unavailable": "अनुपलब्ध",
    "Accept": "स्वीकारा",
    "Decline": "नकार द्या",
    "Cancel": "रद्द करा",
    "Main menu": "मुख्य मेनू",
    "Your current process was cancelled.": "तुमची सध्याची प्रक्रिया रद्द केली आहे.",
    "Your session was reset.": "तुमचे सत्र रीसेट केले आहे.",
  },
};

type Session = {
  phone: string;
  current_step: string;
  session_data: Record<string, unknown>;
  updated_at?: string;
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function digitsOnly(value: unknown): string {
  return String(value ?? "").replace(/[^0-9]/g, "");
}

function isAdminPhone(phone: string): boolean {
  return ADMIN_PHONES.includes(digitsOnly(phone));
}

function normalizeCity(value: unknown): string {
  return String(value ?? "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function generateOtp(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function maskDonorName(fullName: unknown): string {
  const parts = String(fullName ?? "Registered donor").trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function buildShareableAppealLink(reqId: string, bloodGroup: string, city: string): string {
  const shortId = reqId.slice(0, 8);
  return `https://wa.me/919529740548?text=MENU%20(Request%20ID:%20${shortId}%20-%20${encodeURIComponent(bloodGroup)}%20in%20${encodeURIComponent(city)})`;
}

function getAlertCooldownHours(urgency: unknown): number {
  const level = String(urgency ?? "Normal").trim().toLowerCase();
  if (level === "emergency") return 0; // immediate override
  if (level === "urgent") return 2;    // 2-hour cooldown
  return DONOR_COOLDOWN_HOURS;         // 4-hour cooldown for Normal
}

function buildSmsAlert(req: any, lang: string): string {
  const shortId = String(req.id).slice(0, 8);
  const bg = String(req.blood_group);
  const units = String(req.units);
  const hosp = String(req.hospital_name);

  if (lang === "hi") {
    return `LIFELINE: ${hosp} में ${bg} रक्त (${units} यूनिट) की तुरंत जरूरत है। स्वीकार करने के लिए ${IVR_NUMBER} पर कॉल करें और 3 दबाएं। ID: ${shortId}`;
  }
  if (lang === "mr") {
    return `LIFELINE: ${hosp} येथे ${bg} रक्ताची (${units} युनिट) तातडीने गरज आहे. स्वीकारण्यासाठी ${IVR_NUMBER} वर कॉल करा आणि 3 दाबा. ID: ${shortId}`;
  }
  return `LIFELINE: Urgent ${bg} blood (${units} units) needed at ${hosp}. Call ${IVR_NUMBER} and press 3 to accept. ID: ${shortId}`;
}

async function sendPlainSms(toDigits: string, body: string) {
  if (!SMS_PROVIDER_URL || !SMS_API_KEY) {
    console.log("[SMS DRY-RUN]", toDigits, body);
    return;
  }
  const res = await fetch(SMS_PROVIDER_URL, {
    method: "POST",
    headers: {
      Authorization: SMS_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ to: `+${toDigits}`, message: body }),
  });
  if (!res.ok) {
    throw new Error(`SMS send failed (${res.status}): ${await res.text()}`);
  }
}

function translateText(text: string, language: Language | null): string {
  if (!language || language === "en") return text;
  let result = text;
  for (const [source, translated] of Object.entries(LANGUAGE_TEXT[language])) {
    result = result.split(source).join(translated);
  }
  return result;
}

function translatePayload(value: any, language: Language | null): any {
  if (!language || language === "en") return value;
  if (typeof value === "string") return translateText(value, language);
  if (Array.isArray(value)) return value.map((item) => translatePayload(item, language));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = translatePayload(v, language);
    return out;
  }
  return value;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(QR_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signDonorQrToken(donorId: string): Promise<string> {
  const sig = (await sha256Hex(`${donorId}:${QR_SIGNING_SECRET}`)).slice(0, 16);
  return `LIFELINE_QR:${donorId}:${sig}`;
}

async function signRequestDonorQr(requestId: string, donorId: string, ttlHours = REQUEST_QR_TTL_HOURS): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + Math.max(1, ttlHours) * 3600;
  const payload = `${requestId}:${donorId}:${exp}`;
  const sig = (await hmacHex(payload)).slice(0, 24);
  return `LIFELINE_REQ_QR:${requestId}:${donorId}:${exp}:${sig}`;
}

function buildQrImageUrl(payload: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(payload)}`;
}

function addDaysIsoDate(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getCooldownDaysForGender(gender: unknown): { days: number; label: string } {
  const normalized = String(gender ?? "").trim().toLowerCase();
  if (normalized === "male") {
    return { days: DONATION_COOLDOWN_DAYS_MALE, label: "3-month (90-day)" };
  }
  return { days: DONATION_COOLDOWN_DAYS_FEMALE, label: "4-month (120-day)" };
}

async function supabaseRequest(path: string, method = "GET", body?: unknown) {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error("Missing Lifeline Supabase secrets");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : "return=minimal",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) {
    console.error("Supabase error:", response.status, path, text);
    throw new Error(`Supabase request failed (${response.status}) on ${path}: ${text.slice(0, 180)}`);
  }

  return text ? JSON.parse(text) : null;
}

async function downloadWhatsAppMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (!ACCESS_TOKEN) throw new Error("Missing WhatsApp access token");
  const metaRes = await fetch(`https://graph.facebook.com/${API_VERSION}/${mediaId}`, {
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
  });
  if (!metaRes.ok) {
    throw new Error(`Failed to fetch WhatsApp media metadata (${metaRes.status})`);
  }
  const metaJson = await metaRes.json();

  const imgRes = await fetch(metaJson.url, {
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
  });
  if (!imgRes.ok) {
    throw new Error(`Failed to download WhatsApp media (${imgRes.status})`);
  }
  const mimeType = String(metaJson.mime_type || "image/jpeg");
  const bytes = new Uint8Array(await imgRes.arrayBuffer());
  return { bytes, mimeType };
}

async function decodeQrFromWhatsAppMedia(mediaId: string): Promise<string | null> {
  const { bytes, mimeType } = await downloadWhatsAppMedia(mediaId);
  const ext = mimeType.includes("png") ? "png" : "jpg";
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mimeType }), `qr.${ext}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(QR_DECODER_URL, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const data = json?.[0]?.symbol?.[0]?.data;
    return typeof data === "string" && data.trim() ? data.trim() : null;
  } catch (err) {
    console.error("QR decode failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadAndUploadPrescription(mediaId: string, requestId: string): Promise<string> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error("Missing Supabase secrets for media upload");
  }
  const { bytes, mimeType } = await downloadWhatsAppMedia(mediaId);
  const ext = mimeType.includes("png") ? "png" : "jpg";

  const storagePath = `${requestId}/prescription.${ext}`;
  const uploadRes = await fetch(`${SUPABASE_URL}/storage/v1/object/prescriptions/${storagePath}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": mimeType,
      "x-upsert": "true",
    },
    body: bytes,
  });
  if (!uploadRes.ok) {
    throw new Error(`Prescription upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }
  return storagePath;
}

async function lookupPincode(rawPin: string): Promise<{ pincode: string; district: string; state: string } | null> {
  const pin = digitsOnly(rawPin);
  if (!/^\d{6}$/.test(pin)) return null;

  const cached = await supabaseRequest(
    `pincode_cache?pincode=eq.${encodeURIComponent(pin)}&select=pincode,district,state&limit=1`,
  );
  if (cached?.length) return cached[0];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json();
    const entry = Array.isArray(json) ? json[0] : null;
    const po = entry?.Status === "Success" && entry?.PostOffice?.length ? entry.PostOffice[0] : null;
    if (!po) return null;

    const record = {
      pincode: pin,
      district: String(po.District ?? "").trim(),
      state: String(po.State ?? "").trim(),
      post_office: String(po.Name ?? "").trim(),
    };

    await fetch(`${SUPABASE_URL}/rest/v1/pincode_cache?on_conflict=pincode`, {
      method: "POST",
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(record),
    });

    return { pincode: record.pincode, district: record.district, state: record.state };
  } catch (err) {
    console.error("PIN lookup failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function sendDigiLockerFirstPrompt(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: {
        text:
          `Step 1 — Verify with DigiLocker?\n\n` +
          `• Yes: Auto-fills your details & gives a Verified Donor badge (no raw ID numbers are stored).\n` +
          `• No: Register manually as Unverified (you can verify anytime later from the Main Menu).`,
      },
      action: {
        buttons: [
          { type: "reply", reply: { id: "dl_yes", title: "Yes, DigiLocker" } },
          { type: "reply", reply: { id: "dl_no", title: "No, Manual" } },
          { type: "reply", reply: { id: "nav_cancel", title: "Cancel" } },
        ],
      },
    },
  });
}

async function sendGenderMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: "Select your gender (used to set standard 3-month / 4-month donation recovery cooldowns):" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "gender_Male", title: "Male" } },
          { type: "reply", reply: { id: "gender_Female", title: "Female" } },
          { type: "reply", reply: { id: "gender_Other", title: "Other" } },
        ],
      },
    },
  });
}

async function sendOrgTypeMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: "Are you registering an NGO / Sanghatan or a Hospital / Blood Bank?" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "orgtype_NGO", title: "NGO" } },
          { type: "reply", reply: { id: "orgtype_Hospital", title: "Hospital" } },
          { type: "reply", reply: { id: "nav_cancel", title: "Cancel" } },
        ],
      },
    },
  });
}

async function verifyMetaSignature(rawBody: string, signatureHeader: string | null): Promise<boolean> {
  if (!META_APP_SECRET) return true;
  if (!signatureHeader?.startsWith("sha256=")) return false;

  const expectedHex = signatureHeader.slice(7).toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(META_APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const computedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (computedHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) diff |= computedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  return diff === 0;
}

async function recordDonorResponseAtomically(
  requestId: string,
  donorId: string,
  response: "Accepted" | "Declined",
): Promise<"accepted" | "declined" | "closed"> {
  const result = await supabaseRequest("rpc/lifeline_record_donor_response", "POST", {
    p_request_id: requestId,
    p_donor_id: donorId,
    p_response: response,
  });
  const value = Array.isArray(result) ? result[0] : result;
  if (value === "accepted" || value === "declined" || value === "closed") return value;
  throw new Error(`Unexpected RPC result: ${JSON.stringify(result)}`);
}

async function getSession(phone: string): Promise<Session | null> {
  const rows = await supabaseRequest(
    `whatsapp_sessions?phone=eq.${encodeURIComponent(phone)}&select=phone,current_step,session_data,updated_at&limit=1`,
  );
  const session: Session | null = rows?.[0] ?? null;
  if (!session?.updated_at) return session;

  const ageHours = (Date.now() - new Date(session.updated_at).getTime()) / (1000 * 60 * 60);
  if (ageHours > SESSION_TTL_HOURS && session.current_step !== "menu") {
    const lang = session.session_data?.language;
    return { phone, current_step: "menu", session_data: lang ? { language: lang } : {} };
  }
  return session;
}

async function getLanguage(phone: string): Promise<Language | null> {
  const session = await getSession(phone);
  const v = session?.session_data?.language;
  return v === "hi" || v === "mr" || v === "en" ? v : null;
}

async function saveSession(phone: string, current_step: string, session_data: Record<string, unknown> = {}) {
  const prev = await getSession(phone);
  const lang = session_data.language ?? prev?.session_data?.language;
  const safeData = lang ? { ...session_data, language: lang } : session_data;

  const response = await fetch(`${SUPABASE_URL}/rest/v1/whatsapp_sessions?on_conflict=phone`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      phone,
      current_step,
      session_data: safeData,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) throw new Error(`Could not save WhatsApp session (${response.status})`);
}

async function clearSession(phone: string) {
  const existing = await getSession(phone);
  const lang = existing?.session_data?.language;
  await saveSession(phone, "menu", lang ? { language: lang } : {});
}

async function sendWhatsAppMessage(to: string, text: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) throw new Error("Missing WhatsApp API secrets");
  const lang = await getLanguage(to);
  const body = translateText(text, lang);

  const response = await fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { body },
    }),
  });
  if (!response.ok) {
    const errText = await response.text();
    if (errText.includes("131047")) {
      console.warn("Outside 24h window for", to, "— template required");
      return;
    }
    throw new Error(`WhatsApp text failed (${response.status}): ${errText}`);
  }
}

async function sendWhatsAppImage(to: string, imageUrl: string, caption: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) throw new Error("Missing WhatsApp API secrets");
  const lang = await getLanguage(to);
  const response = await fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "image",
      image: { link: imageUrl, caption: translateText(caption, lang) },
    }),
  });
  if (!response.ok) {
    throw new Error(`WhatsApp image failed (${response.status}): ${await response.text()}`);
  }
}

async function sendWhatsAppPayload(to: string, payload: Record<string, unknown>) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) throw new Error("Missing WhatsApp API secrets");
  const lang = await getLanguage(to);
  const translated = translatePayload(payload, lang);

  const enforceLimits = (value: any, inReply = false): any => {
    if (Array.isArray(value)) return value.map((item) => enforceLimits(item, inReply));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (k === "reply" && v && typeof v === "object") out[k] = enforceLimits(v, true);
        else if (k === "title" && typeof v === "string") out[k] = v.slice(0, inReply ? 20 : 24);
        else out[k] = enforceLimits(v, inReply);
      }
      return out;
    }
    return value;
  };

  const response = await fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      ...enforceLimits(translated),
    }),
  });
  if (!response.ok) throw new Error(`WhatsApp interactive failed (${response.status}): ${await response.text()}`);
}

async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  bodyParameters: string[],
  buttonPayloads: string[] = [],
  languageCode: string = "en",
) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) throw new Error("Missing WhatsApp API secrets");
  const components: Record<string, unknown>[] = [];
  if (bodyParameters.length) {
    components.push({
      type: "body",
      parameters: bodyParameters.map((v) => ({ type: "text", text: String(v).slice(0, 1000) })),
    });
  }
  buttonPayloads.forEach((payload, i) => {
    components.push({
      type: "button",
      sub_type: "quick_reply",
      index: String(i),
      parameters: [{ type: "payload", payload }],
    });
  });

  const doSend = async (code: string) =>
    fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: { name: templateName, language: { code }, components },
      }),
    });

  let response = await doSend(languageCode);
  if (!response.ok && languageCode !== "en") {
    response = await doSend("en");
  }
  if (!response.ok) {
    throw new Error(`WhatsApp template failed (${response.status}): ${await response.text()}`);
  }
}

async function sendLanguageMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: "Please select your language:" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "language_en", title: "English" } },
          { type: "reply", reply: { id: "language_hi", title: "हिंदी" } },
          { type: "reply", reply: { id: "language_mr", title: "मराठी" } },
        ],
      },
    },
  });
}

// WhatsApp list messages allow AT MOST 10 rows total across all sections.
async function sendMainMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: MENU },
      action: {
        button: "Choose an option",
        sections: [{
          title: "LIFELINE services",
          rows: [
            { id: "menu_1", title: "Register as donor", description: "Join the blood donor network" },
            { id: "menu_2", title: "Find blood donors", description: "Search by blood group and city" },
            { id: "menu_3", title: "Request blood", description: "Create a blood request" },
            { id: "menu_4", title: "View my requests", description: "Check or close your requests" },
            { id: "menu_5", title: "Browse requests", description: "Open requests & accept/decline" },
            { id: "menu_6", title: "Update availability", description: "Change donor availability" },
            { id: "menu_7", title: "Register NGO/Hospital", description: "Partner onboarding & verifier access" },
            { id: "menu_9", title: "Donor history", description: "View verified past donations" },
            { id: "menu_10", title: "Upload camp register", description: "Send photo of Sanghatan register" },
            { id: "menu_11", title: "Scan QR", description: "Requester: verify donor QR & close" },
          ],
        }],
      },
    },
  });
}

async function sendBloodGroupMenu(to: string, purpose: "register" | "search" | "request") {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: purpose === "register" ? "Select your blood group." : "Select the blood group you need." },
      action: {
        button: "Select blood group",
        sections: [{
          title: "Blood groups",
          rows: BLOOD_GROUPS.map((g) => ({ id: `blood_${g.replace("+", "plus").replace("-", "minus")}`, title: g })),
        }],
      },
    },
  });
}

async function sendComponentMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Select the blood component required:" },
      action: {
        button: "Select component",
        sections: [{
          title: "Components",
          rows: COMPONENTS.map((c, i) => ({ id: `comp_${i}`, title: c })),
        }],
      },
    },
  });
}

async function sendUnitsMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "How many units of blood are required?" },
      action: {
        button: "Select units",
        sections: [{
          title: "Units required",
          rows: [1, 2, 3, 4, 5].map((u) => ({ id: `units_${u}`, title: `${u} unit${u > 1 ? "s" : ""}` })),
        }],
      },
    },
  });
}

async function sendUrgencyMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Select the urgency of this blood request." },
      action: {
        button: "Select urgency",
        sections: [{
          title: "Request urgency",
          rows: [
            { id: "urgency_Normal", title: "Normal", description: "Routine requirement (4h cooldown)" },
            { id: "urgency_Urgent", title: "Urgent", description: "Needed soon (2h cooldown)" },
            { id: "urgency_Emergency", title: "Emergency", description: "Immediate alert (no cooldown)" },
          ],
        }],
      },
    },
  });
}

async function sendRequestList(to: string, requests: any[]) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Select a pending blood request to respond to." },
      action: {
        button: "View requests",
        sections: [{
          title: "Matching requests",
          rows: requests.slice(0, 10).map((r: any) => ({
            id: `request_${r.id}`,
            title: `${r.blood_group} · ${r.units} unit${Number(r.units) > 1 ? "s" : ""}`.slice(0, 24),
            description: `${r.hospital_name} · ${r.city} · ${r.urgency}`.slice(0, 72),
          })),
        }],
      },
    },
  });
}

async function sendAcceptDeclineMenu(to: string, requestId: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: `Would you like to respond to request ${requestId.slice(0, 8)}?` },
      action: {
        buttons: [
          { type: "reply", reply: { id: `accept_${requestId}`, title: "Accept" } },
          { type: "reply", reply: { id: `decline_${requestId}`, title: "Decline" } },
        ],
      },
    },
  });
}

async function sendAvailabilityMenu(to: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: "Choose your donor availability status." },
      action: {
        buttons: [
          { type: "reply", reply: { id: "availability_true", title: "Available" } },
          { type: "reply", reply: { id: "availability_false", title: "Unavailable" } },
        ],
      },
    },
  });
}

async function sendRequestConfirmation(to: string, body: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: {
        buttons: [
          { type: "reply", reply: { id: "request_confirm", title: "Confirm request" } },
          { type: "reply", reply: { id: "nav_cancel", title: "Cancel" } },
        ],
      },
    },
  });
}

async function sendPromptWithNavigation(to: string, body: string) {
  await sendWhatsAppPayload(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: {
        buttons: [
          { type: "reply", reply: { id: "nav_cancel", title: "Cancel" } },
          { type: "reply", reply: { id: "nav_menu", title: "Main menu" } },
        ],
      },
    },
  });
}

function cleanText(message: any): string {
  if (message?.type === "text") return String(message.text?.body ?? "").trim();
  if (message?.type === "button") return String(message.button?.payload ?? message.button?.text ?? "").trim();
  if (message?.type === "interactive") {
    const i = message.interactive ?? {};
    const id = i.list_reply?.id ?? i.button_reply?.id ?? "";
    if (id.startsWith("menu_")) return id.slice(5);
    if (id.startsWith("language_")) return `LANG_${id.slice(9)}`;
    if (id.startsWith("gender_")) return `GENDER_${id.slice(7)}`;
    if (id.startsWith("orgtype_")) return `ORGTYPE_${id.slice(8)}`;
    if (id.startsWith("blood_")) return id.slice(6).replace("plus", "+").replace("minus", "-");
    if (id.startsWith("comp_")) return COMPONENTS[Number(id.slice(5))] ?? "Whole Blood";
    if (id.startsWith("units_")) return id.slice(6);
    if (id.startsWith("urgency_")) return id.slice(8);
    if (id === "request_confirm") return "CONFIRM_REQUEST";
    if (id === "verify_digilocker") return "VERIFY_DIGILOCKER";
    if (id === "dl_yes") return "DL_YES";
    if (id === "dl_no") return "DL_NO";
    if (id === "nav_cancel") return "CANCEL";
    if (id === "nav_menu") return "MENU";
    if (id.startsWith("request_") || id.startsWith("accept_") || id.startsWith("decline_") || id.startsWith("availability_")) return id;
    return String(i.list_reply?.title ?? i.button_reply?.title ?? "").trim();
  }
  return "";
}

async function getHelplinesText(cityNorm: string): Promise<string> {
  const banks = await supabaseRequest(
    `blood_bank_helplines?city_norm=eq.${encodeURIComponent(cityNorm)}&select=bank_name,phone&limit=3`,
  );
  if (!banks?.length) return "";
  return `\n\nEmergency licensed blood banks:\n${banks.map((b: any) => `• ${b.bank_name}: ${b.phone}`).join("\n")}`;
}

async function notifyMatchingDonors(request: any) {
  const today = new Date().toISOString().slice(0, 10);
  const city = String(request.city ?? "").trim();
  const bloodGroup = String(request.blood_group ?? "").toUpperCase();
  if (!city || !BLOOD_GROUPS.includes(bloodGroup) || !request.id) return { matched: 0, notified: 0 };

  const donors = await supabaseRequest(
    `donors?blood_group=eq.${encodeURIComponent(bloodGroup)}&available=eq.true&select=id,full_name,phone,city,next_eligible_date,last_notified_at,verification_status,outreach_opt_in,opt_in_source,preferred_language&limit=2000`,
  );
  const normalizedCity = normalizeCity(city);
  const requesterDigits = digitsOnly(request.requester_phone);
  const cooldownHours = getAlertCooldownHours(request.urgency);
  const cooldownMs = cooldownHours * 60 * 60 * 1000;

  const eligible = (donors ?? [])
    .filter((d: any) => {
      const p = digitsOnly(d.phone);
      const recentlyNotified = cooldownMs > 0 && d.last_notified_at &&
        (Date.now() - new Date(d.last_notified_at).getTime()) < cooldownMs;
      const optedIn = d.outreach_opt_in !== false;
      return p &&
        optedIn &&
        normalizeCity(d.city) === normalizedCity &&
        (!d.next_eligible_date || d.next_eligible_date <= today) &&
        !recentlyNotified &&
        p !== requesterDigits;
    })
    .sort((a: any, b: any) => {
      const aVerified = a.verification_status === "digilocker_verified" ? 1 : 0;
      const bVerified = b.verification_status === "digilocker_verified" ? 1 : 0;
      return bVerified - aVerified;
    })
    .slice(0, MAX_ALERTS_PER_WAVE);

  let notified = 0;
  for (const donor of eligible) {
    const recipient = digitsOnly(donor.phone);
    const prior = await supabaseRequest(
      `donor_request_notifications?request_id=eq.${encodeURIComponent(String(request.id))}&donor_id=eq.${encodeURIComponent(String(donor.id))}&select=id,status&limit=1`,
    );
    let notificationId: string | undefined;
    if (prior?.length) {
      if (prior[0].status !== "Failed") continue;
      notificationId = String(prior[0].id);
      await supabaseRequest(`donor_request_notifications?id=eq.${encodeURIComponent(notificationId)}`, "PATCH", {
        status: "Queued", sent_at: null, response: null, responded_at: null,
      });
    } else {
      const created = await supabaseRequest("donor_request_notifications", "POST", {
        request_id: request.id,
        donor_id: donor.id,
        recipient_phone: `+${recipient}`,
        status: "Queued",
      });
      notificationId = created?.[0]?.id;
    }

    try {
      if (donor.opt_in_source === "voice_ivr") {
        const smsText = buildSmsAlert(request, String(donor.preferred_language ?? "en"));
        await sendPlainSms(recipient, smsText);
      } else {
        await sendWhatsAppTemplate(
          recipient,
          "lifeline_blood_request_alert",
          [
            `${String(request.hospital_name)} (${String(request.component_type ?? "Whole Blood")})`,
            bloodGroup,
            String(request.units),
            city,
            String(request.urgency),
          ],
          [`ACCEPT_${request.id}`, `DECLINE_${request.id}`],
          String(donor.preferred_language ?? "en"),
        );
      }
      if (notificationId) {
        await supabaseRequest(`donor_request_notifications?id=eq.${encodeURIComponent(notificationId)}`, "PATCH", {
          status: "Sent",
          sent_at: new Date().toISOString(),
        });
      }
      await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(donor.id))}`, "PATCH", {
        last_notified_at: new Date().toISOString(),
      });
      notified++;
    } catch (error) {
      console.error("Donor notification failed for", recipient, error);
      if (notificationId) {
        await supabaseRequest(`donor_request_notifications?id=eq.${encodeURIComponent(notificationId)}`, "PATCH", {
          status: "Failed",
        });
      }
    }
  }
  return { matched: eligible.length, notified };
}

async function escalateStaleRequestsAfter6Hours() {
  await supabaseRequest("rpc/lifeline_release_expired_holds", "POST", {});

  const cutoffIso = new Date(Date.now() - ESCALATION_HOURS * 60 * 60 * 1000).toISOString();
  const staleRequests = await supabaseRequest(
    `blood_requests?status=eq.Pending&escalation_wave=eq.0&created_at=lte.${encodeURIComponent(cutoffIso)}&select=id,hospital_name,blood_group,component_type,units,units_pledged,city,urgency,requester_phone&limit=25`,
  );

  let escalated = 0;
  for (const req of staleRequests ?? []) {
    const cityNorm = normalizeCity(req.city);
    const neighbors = await supabaseRequest(
      `city_neighbors?city_norm=eq.${encodeURIComponent(cityNorm)}&select=neighbor_city_norm,priority&order=priority.asc&limit=5`,
    );
    const nearbyCities = (neighbors ?? []).map((n: any) => String(n.neighbor_city_norm));
    if (!nearbyCities.length) continue;

    let totalNotified = 0;
    for (const neighborCity of nearbyCities) {
      const res = await notifyMatchingDonors({ ...req, city: neighborCity });
      totalNotified += res.notified;
    }

    await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(String(req.id))}`, "PATCH", {
      escalation_wave: 1,
      escalated_at: new Date().toISOString(),
    });
    escalated++;

    if (req.requester_phone) {
      try {
        await sendWhatsAppMessage(
          digitsOnly(req.requester_phone),
          `No response within ${ESCALATION_HOURS} hours in ${req.city}. Lifeline expanded alerts to nearby cities (${nearbyCities.join(", ")}) — ${totalNotified} additional alert(s) sent.`,
        );
      } catch (e) {
        console.error("Escalation requester alert failed:", e);
      }
    }
  }
  return { escalated };
}

async function verifyDonationByRequesterQr(params: {
  qrPayload: string;
  requesterPhone: string;
  unitsDonated?: number;
}) {
  const parts = String(params.qrPayload ?? "").trim().split(":");
  if (parts[0] === "LIFELINE_QR") {
    return {
      ok: false,
      status: 400,
      error: "Static donor profile passes cannot verify a request. Ask the donor for their Request Verification QR.",
    };
  }
  if (parts.length !== 5 || parts[0] !== "LIFELINE_REQ_QR") {
    return { ok: false, status: 400, error: "Invalid request QR format." };
  }

  const [, requestId, donorId, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, status: 401, error: "This Request Verification QR has expired." };
  }

  const expectedSig = (await hmacHex(`${requestId}:${donorId}:${expRaw}`)).slice(0, 24);
  if (sig !== expectedSig) {
    return { ok: false, status: 401, error: "Invalid QR signature." };
  }

  const reqRows = await supabaseRequest(
    `blood_requests?id=eq.${encodeURIComponent(requestId)}&select=id,requester_phone,hospital_name,city,blood_group,status,qr_verified_at&limit=1`,
  );
  const reqObj = reqRows?.[0];
  if (!reqObj) {
    return { ok: false, status: 404, error: "Blood request not found." };
  }
  if (digitsOnly(reqObj.requester_phone) !== digitsOnly(params.requesterPhone)) {
    return {
      ok: false,
      status: 403,
      error: "Unauthorized: only the blood requester who created this request can scan this QR.",
    };
  }
  if (reqObj.qr_verified_at || reqObj.status === "Closed") {
    return { ok: false, status: 409, error: "This QR has already been used or the request is already closed." };
  }

  const acceptedRows = await supabaseRequest(
    `donor_request_notifications?request_id=eq.${encodeURIComponent(requestId)}&donor_id=eq.${encodeURIComponent(donorId)}&status=eq.Accepted&select=id&limit=1`,
  );
  if (!acceptedRows?.length) {
    return { ok: false, status: 403, error: "Donor has not accepted this request." };
  }

  const donors = await supabaseRequest(
    `donors?id=eq.${encodeURIComponent(donorId)}&select=id,full_name,phone,blood_group,gender,city&limit=1`,
  );
  const donor = donors?.[0];
  if (!donor) {
    return { ok: false, status: 404, error: "Donor not found." };
  }

  const today = new Date().toISOString().slice(0, 10);
  const cooldown = getCooldownDaysForGender(donor.gender);
  const nextEligibleDate = addDaysIsoDate(cooldown.days);
  const units = Number.isInteger(params.unitsDonated) && (params.unitsDonated ?? 0) > 0 ? params.unitsDonated! : 1;

  await supabaseRequest("donation_history", "POST", {
    donor_id: donor.id,
    request_id: requestId,
    donation_date: today,
    hospital_name: reqObj.hospital_name,
    city: reqObj.city ?? donor.city ?? null,
    units_donated: units,
    verified: true,
    verified_by: `requester:${digitsOnly(params.requesterPhone)}`,
  });

  await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(donor.id))}`, "PATCH", {
    next_eligible_date: nextEligibleDate,
    available: false,
  });

  await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(requestId)}`, "PATCH", {
    status: "Closed",
    closed_reason: "fulfilled_requester_qr_verified",
    qr_verified_at: new Date().toISOString(),
    qr_verified_by_phone: `+${digitsOnly(params.requesterPhone)}`,
  });

  const donorDigits = digitsOnly(donor.phone);
  if (donorDigits) {
    try {
      await sendWhatsAppMessage(
        donorDigits,
        `Donation verified by requester! ❤️\n\n` +
          `• Request: *${requestId.slice(0, 8)}* (${reqObj.hospital_name})\n` +
          `• Date: *${today}*\n` +
          `• Recovery Cooldown (${cooldown.label}): Next eligible date is *${nextEligibleDate}*.\n\n` +
          `Thank you for saving a life!`,
      );
    } catch (err) {
      console.error("Post-donation WhatsApp notice failed:", err);
    }
  }

  return {
    ok: true,
    status: 200,
    request_id: requestId,
    donor_id: donor.id,
    donor_name: donor.full_name,
    gender: donor.gender ?? null,
    blood_group: donor.blood_group,
    donation_date: today,
    cooldown_days: cooldown.days,
    next_eligible_date: nextEligibleDate,
    verified: true,
  };
}

async function processRequesterQrScan(phone: string, qrPayload: string) {
  const normalized = `+${digitsOnly(phone)}`;
  const res = await verifyDonationByRequesterQr({
    qrPayload,
    requesterPhone: normalized,
  });
  await clearSession(phone);

  if (!res.ok) {
    await sendWhatsAppMessage(
      phone,
      `QR verification failed: ${res.error}\n\nMake sure you scan the donor's *Request Verification QR* using the same WhatsApp number that created the request.`,
    );
    return;
  }

  await sendWhatsAppMessage(
    phone,
    `Donation verified & request closed! ❤️\n\n` +
      `• Request: *${String(res.request_id).slice(0, 8)}*\n` +
      `• Donor: *${res.donor_name}* (${res.blood_group})\n` +
      `• Next Eligible Date: *${res.next_eligible_date}*\n\n` +
      `Reply MENU to return.`,
  );
}

// Read-only info pass (does NOT close requests or start cooldowns).
async function sendDonorQrPass(phone: string, normalizedPhone: string) {
  const donors = await supabaseRequest(
    `donors?phone=eq.${encodeURIComponent(normalizedPhone)}&select=id,full_name,blood_group,gender,next_eligible_date&limit=1`,
  );
  const donor = donors?.[0];
  if (!donor) {
    await sendWhatsAppMessage(phone, "No donor profile found. Register using option 1 first.");
    return;
  }
  const qrToken = await signDonorQrToken(String(donor.id));
  const qrImageUrl = buildQrImageUrl(qrToken);
  const today = new Date().toISOString().slice(0, 10);
  const cooldown = getCooldownDaysForGender(donor.gender);
  const eligibleText = donor.next_eligible_date && donor.next_eligible_date > today
    ? `Cooldown active until ${donor.next_eligible_date}`
    : "Eligible now";
  await sendWhatsAppImage(
    phone,
    qrImageUrl,
    `LIFELINE Donor Info Pass (Read-Only)\n${donor.full_name} (${donor.blood_group}${donor.gender ? ` · ${donor.gender}` : ""})\nStatus: ${eligibleText}\nNote: This profile pass does NOT verify a request. When you accept a request, you receive a one-time Request Verification QR for the requester.\nStandard cooldown: ${cooldown.label}.`,
  );
}

async function notifyAdminsOfPartner(org: {
  id: string;
  org_type: string;
  ngo_name: string;
  city: string;
  phone: string;
  license_or_reg_no?: string | null;
}) {
  if (!ADMIN_PHONES.length) return;
  const msg =
    `New ${org.org_type} Registration Pending Review\n` +
    `• Name: *${org.ngo_name}*\n` +
    `• City: ${org.city}\n` +
    `• Phone: ${org.phone}\n` +
    `• Reg/License: ${org.license_or_reg_no || "Not provided"}\n\n` +
    `Reply:\nAPPROVE_ORG ${org.id.slice(0, 8)}\nREJECT_ORG ${org.id.slice(0, 8)}`;

  for (const admin of ADMIN_PHONES) {
    try {
      await sendWhatsAppMessage(admin, msg);
    } catch (err) {
      console.error("Admin partner alert failed for", admin, err);
    }
  }
}

async function upsertDonorNotificationStatus(
  requestId: string,
  donorId: string,
  recipientPhone: string,
  status: "Accepted" | "Declined",
) {
  await fetch(`${SUPABASE_URL}/rest/v1/donor_request_notifications?on_conflict=request_id,donor_id`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      request_id: requestId,
      donor_id: donorId,
      recipient_phone: recipientPhone,
      status,
      response: status,
      responded_at: new Date().toISOString(),
    }),
  });
}

async function handleAutomaticDonorResponse(phone: string, input: string): Promise<boolean> {
  const isAccept = input.startsWith("accept_") || input.startsWith("ACCEPT_");
  const isDecline = input.startsWith("decline_") || input.startsWith("DECLINE_");
  if (!isAccept && !isDecline) return false;

  const requestId = input.slice(isAccept ? 7 : 8);
  const normalizedPhone = `+${digitsOnly(phone)}`;
  const notifications = await supabaseRequest(
    `donor_request_notifications?request_id=eq.${encodeURIComponent(requestId)}&recipient_phone=eq.${encodeURIComponent(normalizedPhone)}&status=eq.Sent&select=id,donor_id,request_id&limit=1`,
  );
  if (!notifications?.length) return false;

  const notification = notifications[0];
  const requests = await supabaseRequest(
    `blood_requests?id=eq.${encodeURIComponent(requestId)}&select=id,hospital_name,hospital_phone,hospital_address,blood_group,component_type,requester_phone,status&limit=1`,
  );
  const request = requests?.[0];
  if (!request || request.status !== "Pending") {
    await sendWhatsAppMessage(phone, "This blood request is no longer open. Reply MENU to view active requests.");
    return true;
  }

  const responseValue = isAccept ? "Accepted" : "Declined";
  const atomicResult = await recordDonorResponseAtomically(requestId, String(notification.donor_id), responseValue);
  if (atomicResult === "closed") {
    await sendWhatsAppMessage(phone, "This blood request has already been filled, expired, or closed. Thank you for responding.");
    return true;
  }

  await supabaseRequest(`donor_request_notifications?id=eq.${encodeURIComponent(String(notification.id))}`, "PATCH", {
    status: responseValue,
    response: responseValue,
    responded_at: new Date().toISOString(),
    hold_expires_at: isAccept ? new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString() : null,
    transit_confirmed: false,
  });

  if (request.requester_phone) {
    try {
      await sendWhatsAppTemplate(
        digitsOnly(request.requester_phone),
        "lifeline_requester_update",
        [
          String(request.hospital_name),
          String(request.blood_group),
          responseValue,
          isAccept ? "A donor has accepted. Ask them to show their Request Verification QR after donation so you can scan it with SCAN QR." : "A donor declined. Other donors may still respond.",
        ],
      );
    } catch (error) {
      console.error("Requester notification failed:", error);
    }
  }

  await sendWhatsAppMessage(
    phone,
    isAccept
      ? `Thank you! Your response has been recorded.\n\nHospital: ${String(request.hospital_name)}\nComponent: ${String(request.component_type ?? "Whole Blood")}\nContact: ${String(request.hospital_phone ?? "Not provided")}\nAddress: ${String(request.hospital_address ?? "Not provided")}\nRequest ID: ${requestId}\n\nReply "ON MY WAY" within ${HOLD_MINUTES} minutes to confirm your hold, or it will be released to other donors. Final eligibility is always confirmed by a licensed blood bank.`
      : "Your decline has been recorded. Thank you for responding.",
  );

  if (isAccept) {
    const reqQrToken = await signRequestDonorQr(requestId, String(notification.donor_id));
    await sendWhatsAppImage(
      phone,
      buildQrImageUrl(reqQrToken),
      `Request Verification QR (Single-Use · ${REQUEST_QR_TTL_HOURS}h)\nRequest: *${requestId.slice(0, 8)}*\nShow this QR ONLY to the blood requester after donation so they can verify and close the request.`,
    );
  }
  return true;
}

async function handleGlobalCommands(phone: string, lower: string, rawInput = ""): Promise<boolean> {
  const normalized = `+${digitsOnly(phone)}`;

  if (["qr", "my qr", "donor qr", "pass"].includes(lower)) {
    await sendDonorQrPass(phone, normalized);
    return true;
  }

  if (["scan qr", "verify qr"].includes(lower)) {
    await saveSession(phone, "request_scan_qr", {});
    await sendPromptWithNavigation(
      phone,
      "Send a *photo of the donor's Request Verification QR* (or paste the `LIFELINE_REQ_QR:...` token) to verify the donation and close your request.",
    );
    return true;
  }

  if (lower.startsWith("verify_qr ")) {
    const payload = (rawInput || lower).slice(10).trim();
    await processRequesterQrScan(phone, payload);
    return true;
  }

  if (["help", "support"].includes(lower)) {
    await sendPromptWithNavigation(
      phone,
      "LIFELINE Help ❤️\n• Coordination aid only — licensed blood banks perform final screening & cross-matching.\n• Type SCAN QR to verify a donor's Request QR.\n• Type QR to view your read-only donor pass.\n• Type STOP to pause alerts.\n• Type DELETE MY DATA to remove your profile.",
    );
    return true;
  }

  if (["yes", "opt in", "optin"].includes(lower)) {
    const rows = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalized)}&select=id&limit=1`);
    if (rows?.length) {
      await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(rows[0].id))}`, "PATCH", {
        available: true,
        outreach_opt_in: true,
        is_phone_verified: true,
      });
      await sendWhatsAppMessage(phone, "Thank you! You are opted in for LIFELINE urgent blood alerts. Reply STOP anytime to pause.");
      await sendMainMenu(phone);
      return true;
    }
  }

  if (["stop", "unsubscribe", "opt out", "optout"].includes(lower)) {
    const rows = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalized)}&select=id&limit=1`);
    if (rows?.length) {
      await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(rows[0].id))}`, "PATCH", {
        available: false,
        outreach_opt_in: false,
      });
    }
    await clearSession(phone);
    await sendWhatsAppMessage(phone, "You are now marked Unavailable and won't receive alerts. Reply MENU anytime to return.");
    return true;
  }

  if (lower === "delete my data") {
    const rows = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalized)}&select=id&limit=1`);
    if (rows?.length) {
      await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(rows[0].id))}`, "PATCH", {
        full_name: "Removed Donor",
        phone: `deleted_${String(rows[0].id)}`,
        available: false,
        outreach_opt_in: false,
        id_doc_hash: null,
        id_doc_last4: null,
      });
    }
    await clearSession(phone);
    await sendWhatsAppMessage(phone, "Your personal details have been removed from active matching. Reply MENU anytime if you wish to re-register.");
    return true;
  }

  if (lower === "on my way" || lower === "omw") {
    const rows = await supabaseRequest(
      `donor_request_notifications?recipient_phone=eq.${encodeURIComponent(normalized)}&status=eq.Accepted&transit_confirmed=eq.false&select=id&limit=1`,
    );
    if (rows?.length) {
      await supabaseRequest(`donor_request_notifications?id=eq.${encodeURIComponent(String(rows[0].id))}`, "PATCH", {
        transit_confirmed: true,
        hold_expires_at: null,
      });
      await sendWhatsAppMessage(phone, "Thanks for confirming! Your pledge is locked in. Please check in at the licensed blood bank desk.");
    } else {
      await sendWhatsAppMessage(phone, "No pending transit hold found for your number.");
    }
    return true;
  }

  if (lower.startsWith("approve_org ") || lower.startsWith("reject_org ")) {
    const isApprove = lower.startsWith("approve_org ");
    if (!isAdminPhone(phone)) {
      await sendWhatsAppMessage(phone, "Unauthorized: admin access required.");
      return true;
    }
    const shortId = lower.split(/\s+/)[1]?.trim() ?? "";
    const pendingOrgs = await supabaseRequest(
      `ngos?status=eq.pending_review&select=id,ngo_name,org_type,phone,city&limit=50`,
    );
    const org = (pendingOrgs ?? []).find((o: any) => String(o.id).toLowerCase().startsWith(shortId));
    if (!org) {
      await sendWhatsAppMessage(phone, `No pending NGO/Hospital matched "${shortId}".`);
      return true;
    }

    await supabaseRequest(`ngos?id=eq.${encodeURIComponent(String(org.id))}`, "PATCH", {
      status: isApprove ? "approved" : "rejected",
      reviewed_by: normalized,
      reviewed_at: new Date().toISOString(),
    });

    if (isApprove) {
      await supabaseRequest("authorized_verifiers", "POST", {
        phone: org.phone,
        org_name: org.ngo_name,
        org_type: org.org_type,
        city: org.city,
      });
      try {
        await sendWhatsAppMessage(
          digitsOnly(org.phone),
          `Approved! *${org.ngo_name}* (${org.org_type}) is now a verified LifeLine partner.`,
        );
      } catch (err) {
        console.error("Partner approval notice failed:", err);
      }
    } else {
      try {
        await sendWhatsAppMessage(
          digitsOnly(org.phone),
          `Your registration for *${org.ngo_name}* was not approved. Reply HELP to contact support.`,
        );
      } catch (err) {
        console.error("Partner rejection notice failed:", err);
      }
    }

    await sendWhatsAppMessage(phone, `${isApprove ? "Approved" : "Rejected"} *${org.ngo_name}* (${org.org_type}).`);
    return true;
  }

  if (lower.startsWith("verify ")) {
    const verifiers = await supabaseRequest(
      `authorized_verifiers?phone=eq.${encodeURIComponent(normalized)}&select=org_name&limit=1`,
    );
    if (!verifiers?.length) {
      await sendWhatsAppMessage(phone, "Unauthorized: only verified NGO/blood-bank coordinators can run VERIFY.");
      return true;
    }
    const shortId = lower.slice(7).trim();
    const history = await supabaseRequest(`donation_history?verified=eq.false&select=id&limit=20`);
    const match = (history ?? []).find((h: any) => String(h.id).toLowerCase().startsWith(shortId));
    if (match) {
      await supabaseRequest(`donation_history?id=eq.${encodeURIComponent(String(match.id))}`, "PATCH", {
        verified: true,
        verified_by: String(verifiers[0].org_name),
      });
      await sendWhatsAppMessage(phone, `Donation ${shortId} marked verified by ${String(verifiers[0].org_name)}.`);
    } else {
      await sendWhatsAppMessage(phone, "No unverified donation record matched that ID.");
    }
    return true;
  }

  if (lower.startsWith("approve ") || lower.startsWith("reject ")) {
    const isApprove = lower.startsWith("approve ");
    const verifiers = await supabaseRequest(
      `authorized_verifiers?phone=eq.${encodeURIComponent(normalized)}&select=org_name&limit=1`,
    );
    if (!verifiers?.length) {
      await sendWhatsAppMessage(phone, "Unauthorized: only verified coordinators can approve or reject requests.");
      return true;
    }
    const shortId = lower.slice(isApprove ? 8 : 7).trim();
    const pending = await supabaseRequest(
      `blood_requests?status=eq.Awaiting_Verification&select=id,hospital_name,blood_group,component_type,units,city,urgency,requester_phone&limit=20`,
    );
    const match = (pending ?? []).find((r: any) => String(r.id).toLowerCase().startsWith(shortId));
    if (!match) {
      await sendWhatsAppMessage(phone, "No unverified request matched that ID.");
      return true;
    }
    if (isApprove) {
      await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(String(match.id))}`, "PATCH", {
        status: "Pending",
        verified_source: true,
        verified_by_org: String(verifiers[0].org_name),
      });
      const res = await notifyMatchingDonors(match);
      await sendWhatsAppMessage(phone, `Approved ${shortId}. Matched: ${res.matched}, Alerts sent: ${res.notified}.`);
    } else {
      await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(String(match.id))}`, "PATCH", {
        status: "Closed",
        closed_reason: "rejected_by_verifier",
      });
      await sendWhatsAppMessage(phone, `Rejected request ${shortId}.`);
    }
    return true;
  }

  if (lower.startsWith("close ")) {
    const shortId = lower.slice(6).trim();
    const myRequests = await supabaseRequest(
      `blood_requests?requester_phone=eq.${encodeURIComponent(normalized)}&status=eq.Pending&select=id,hospital_name&limit=20`,
    );
    const match = (myRequests ?? []).find((r: any) => String(r.id).toLowerCase().startsWith(shortId));
    if (match) {
      await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(String(match.id))}`, "PATCH", {
        status: "Closed", closed_reason: "closed_by_requester",
      });
      await sendWhatsAppMessage(phone, `Closed blood request for ${String(match.hospital_name)}. Thank you for updating LIFELINE.`);
    } else {
      await sendWhatsAppMessage(phone, "No open request matched that ID for your number. Use option 4 to view your request IDs.");
    }
    return true;
  }

  return false;
}

async function handleRequestPrescriptionImage(phone: string, mediaId: string, requestId: string, reqData: Record<string, unknown>) {
  const storagePath = await downloadAndUploadPrescription(mediaId, requestId);
  const otp = generateOtp();
  const expiresAt = new Date(Date.now() + REQUEST_OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();

  await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(requestId)}`, "PATCH", {
    prescription_url: storagePath,
    otp_code: otp,
    otp_expires_at: expiresAt,
    otp_verified: false,
  });

  await saveSession(phone, "request_verify_otp", { ...reqData, active_request_id: requestId });
  await sendPromptWithNavigation(
    phone,
    `Prescription received! ✅\n\n` +
      `Step 2/2: Your 6-digit verification OTP is *${otp}* (valid for ${REQUEST_OTP_EXPIRY_MINUTES} minutes).\n\n` +
      `Reply with the 6-digit code to verify and broadcast to matching donors.`,
  );
}

async function handleCampRegisterImage(phone: string, mediaId: string, caption: string) {
  const normalizedPhone = `+${digitsOnly(phone)}`;
  await supabaseRequest("camp_register_uploads", "POST", {
    uploader_phone: normalizedPhone,
    whatsapp_media_id: mediaId,
    caption: caption || null,
    status: "pending_review",
  });
  await clearSession(phone);
  await sendWhatsAppMessage(
    phone,
    `Camp register photo received! ✅\n\nOur admin team will review and add the donors. Each imported donor will receive one simple "Reply YES" opt-in message before getting any alerts.\n\nReply MENU to return.`,
  );
}

async function handleMessage(phone: string, text: string) {
  const input = text.trim();
  const lower = input.toLowerCase();

  if (await handleGlobalCommands(phone, lower, input)) return;
  if (await handleAutomaticDonorResponse(phone, input)) return;

  if (input === "VERIFY_DIGILOCKER") {
    const normalizedPhone = `+${digitsOnly(phone)}`;
    const verifyUrl = `https://your-domain.com/digilocker/start?phone=${encodeURIComponent(normalizedPhone)}`;
    await sendWhatsAppMessage(
      phone,
      `Tap the link below to securely verify via DigiLocker:\n${verifyUrl}\n\n` +
        `Only your verification status is saved—we never store raw government ID numbers.\n\nReply MENU to return.`,
    );
    return;
  }

  const session = await getSession(phone);
  const savedLanguage = session?.session_data?.language;
  const languageMap: Record<string, Language> = { LANG_en: "en", LANG_hi: "hi", LANG_mr: "mr", english: "en", "हिंदी": "hi", "मराठी": "mr" };
  const selectedLanguage = languageMap[input] ?? languageMap[lower];

  if (selectedLanguage) {
    await saveSession(phone, "menu", { language: selectedLanguage });
    await sendWhatsAppMessage(phone, selectedLanguage === "hi" ? "भाषा हिंदी चुनी गई है।" : selectedLanguage === "mr" ? "मराठी भाषा निवडली आहे." : "English selected.");
    await sendMainMenu(phone);
    return;
  }

  if (["language", "change language", "भाषा", "भाषा बदलें", "भाषा बदला"].includes(lower)) {
    await sendLanguageMenu(phone);
    return;
  }

  if (!savedLanguage) {
    await sendLanguageMenu(phone);
    return;
  }

  if (["menu", "hi", "hello", "start", "0"].includes(lower)) {
    await clearSession(phone);
    await sendMainMenu(phone);
    return;
  }

  if (lower === "cancel") {
    await clearSession(phone);
    await sendWhatsAppMessage(phone, "Your current process was cancelled.");
    await sendMainMenu(phone);
    return;
  }

  const step = session?.current_step ?? "menu";
  const data = session?.session_data ?? {};
  const normalizedPhone = `+${digitsOnly(phone)}`;

  if (step === "request_scan_qr") {
    await processRequesterQrScan(phone, input);
    return;
  }

  if (step === "menu") {
    if (input === "1") {
      await saveSession(phone, "donor_ask_verification", {});
      await sendDigiLockerFirstPrompt(phone);
      return;
    }
    if (input === "2") {
      await saveSession(phone, "find_blood_group", {});
      await sendBloodGroupMenu(phone, "search");
      return;
    }
    if (input === "3") {
      await saveSession(phone, "request_hospital", {});
      await sendPromptWithNavigation(phone, "Let's create a blood request.\n\nEnter the hospital name.");
      return;
    }
    if (input === "4") {
      const rows = await supabaseRequest(
        `blood_requests?requester_phone=eq.${encodeURIComponent(normalizedPhone)}&select=id,hospital_name,blood_group,component_type,units,units_pledged,city,status&order=created_at.desc&limit=10`,
      );
      if (!rows?.length) {
        await sendWhatsAppMessage(phone, "No blood requests are linked to this WhatsApp number yet.\n\nReply MENU to return.");
        return;
      }
      const summary = rows.map((r: any, i: number) =>
        `${i + 1}. ${r.hospital_name} · ${r.blood_group} (${r.component_type ?? "Whole Blood"}) · ${r.units_pledged ?? 0}/${r.units} unit(s) · ${r.status}\nVerify QR: SCAN QR · Close: CLOSE ${String(r.id).slice(0, 8)}`
      ).join("\n\n");
      await sendWhatsAppMessage(phone, `Your recent blood requests:\n\n${summary}\n\nReply MENU to return.`);
      return;
    }
    if (input === "5") {
      const donors = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalizedPhone)}&select=id,blood_group,city,available&limit=1`);
      if (!donors?.length) {
        await sendWhatsAppMessage(phone, "Please register as a donor first (option 1).");
        return;
      }
      if (!donors[0].available) {
        await sendWhatsAppMessage(phone, "Your availability is currently Unavailable. Update it in option 6 first.");
        return;
      }
      const requests = await supabaseRequest(
        `blood_requests?blood_group=eq.${encodeURIComponent(donors[0].blood_group)}&city=ilike.${encodeURIComponent(donors[0].city)}&status=eq.Pending&select=id,hospital_name,blood_group,units,city,urgency&order=created_at.desc&limit=10`,
      );
      if (!requests?.length) {
        await sendWhatsAppMessage(phone, `No pending ${donors[0].blood_group} requests in ${donors[0].city}.\n\nReply MENU to return.`);
        return;
      }
      await saveSession(phone, "donor_choose_request", { donor_id: donors[0].id });
      await sendRequestList(phone, requests);
      return;
    }
    if (input === "6") {
      const donors = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalizedPhone)}&select=id&limit=1`);
      if (!donors?.length) {
        await sendWhatsAppMessage(phone, "Please register as a donor first (option 1).");
        return;
      }
      await saveSession(phone, "donor_availability", { donor_id: donors[0].id });
      await sendAvailabilityMenu(phone);
      return;
    }
    if (input === "7") {
      await saveSession(phone, "ngo_type", {});
      await sendOrgTypeMenu(phone);
      return;
    }
    if (input === "8") {
      await sendPromptWithNavigation(
        phone,
        "LIFELINE Help ❤️\n• Coordination aid only — licensed blood banks perform final screening & cross-matching.\n• Type SCAN QR to verify a donor's Request QR.\n• Type QR to view your read-only donor pass.\n• Type STOP to pause alerts.\n• Type DELETE MY DATA to remove your profile.",
      );
      return;
    }
    if (input === "9") {
      const donors = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalizedPhone)}&select=id&limit=1`);
      if (!donors?.length) {
        await sendWhatsAppMessage(phone, "No donor profile found. Register using option 1 first.");
        return;
      }
      const history = await supabaseRequest(
        `donation_history?donor_id=eq.${encodeURIComponent(String(donors[0].id))}&verified=eq.true&select=donation_date,hospital_name,city,units_donated&order=donation_date.desc&limit=20`,
      );
      if (!history?.length) {
        await sendWhatsAppMessage(phone, "No verified donation records were found.\n\nReply MENU to return.");
        return;
      }
      const list = history.map((h: any, i: number) => `${i + 1}. ${h.donation_date} · ${h.hospital_name ?? "Hospital"} · ${h.city ?? ""} · ${h.units_donated ?? 1} unit(s)`).join("\n");
      await sendWhatsAppMessage(phone, `Verified donation history:\n\n${list}\n\nReply MENU to return.`);
      return;
    }
    if (input === "10") {
      await saveSession(phone, "await_camp_photo", {});
      await sendPromptWithNavigation(
        phone,
        "Please send a clear photo of the blood camp register page here.\nYou can add the camp name/date in the caption.",
      );
      return;
    }
    if (input === "11") {
      await saveSession(phone, "request_scan_qr", {});
      await sendPromptWithNavigation(
        phone,
        "Send a *photo of the donor's Request Verification QR* (or paste the `LIFELINE_REQ_QR:...` token) to verify the donation and close your request.",
      );
      return;
    }
    await sendWhatsAppMessage(phone, "Please choose an option from the menu, or reply MENU.");
    return;
  }

  if (step === "donor_ask_verification") {
    if (input === "DL_YES") {
      const verifyUrl = `https://your-domain.com/digilocker/start?phone=${encodeURIComponent(normalizedPhone)}`;
      await saveSession(phone, "donor_name", { verification_choice: "digilocker" });
      await sendWhatsAppMessage(
        phone,
        `Open DigiLocker to verify:\n${verifyUrl}\n\nAfter completing verification, we'll pull your details automatically. Or type your full name to continue manually now.`,
      );
      return;
    }
    if (input === "DL_NO") {
      await saveSession(phone, "donor_name", { verification_choice: "unverified" });
      await sendPromptWithNavigation(phone, "No problem! Let's register you manually as an Unverified Donor.\n\nPlease enter your full name.");
      return;
    }
    await sendDigiLockerFirstPrompt(phone);
    return;
  }

  if (step === "donor_choose_request") {
    if (!input.startsWith("request_")) {
      await sendWhatsAppMessage(phone, "Please select a request from the list, or type CANCEL.");
      return;
    }
    const requestId = input.slice(8);
    await saveSession(phone, "donor_respond_request", { ...data, request_id: requestId });
    await sendAcceptDeclineMenu(phone, requestId);
    return;
  }

  if (step === "donor_respond_request") {
    const isAccept = input.startsWith("accept_");
    const isDecline = input.startsWith("decline_");
    if (!isAccept && !isDecline) {
      await sendWhatsAppMessage(phone, "Please choose Accept or Decline, or type CANCEL.");
      return;
    }
    const requestId = input.slice(isAccept ? 7 : 8);
    const donorId = String(data.donor_id);
    const res = await recordDonorResponseAtomically(requestId, donorId, isAccept ? "Accepted" : "Declined");
    await clearSession(phone);
    if (res === "closed") {
      await sendWhatsAppMessage(phone, "That request has already been filled, expired, or closed.");
      return;
    }
    await upsertDonorNotificationStatus(requestId, donorId, normalizedPhone, isAccept ? "Accepted" : "Declined");

    await sendWhatsAppMessage(phone, isAccept ? "Thank you! Please coordinate with the licensed blood bank before donating." : "Your decline has been recorded. Thank you.");
    if (isAccept) {
      const reqQrToken = await signRequestDonorQr(requestId, donorId);
      await sendWhatsAppImage(
        phone,
        buildQrImageUrl(reqQrToken),
        `Request Verification QR (Single-Use · ${REQUEST_QR_TTL_HOURS}h)\nRequest: *${requestId.slice(0, 8)}*\nShow this QR ONLY to the blood requester after donation so they can verify and close the request.`,
      );
    }
    return;
  }

  if (step === "donor_availability") {
    if (input !== "availability_true" && input !== "availability_false") {
      await sendAvailabilityMenu(phone);
      return;
    }
    const available = input === "availability_true";
    await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(data.donor_id))}`, "PATCH", {
      available,
      outreach_opt_in: available,
    });
    await clearSession(phone);
    await sendWhatsAppMessage(phone, `Your donor availability is now ${available ? "Available" : "Unavailable"}.\n\nReply MENU to return.`);
    return;
  }

  if (step === "ngo_type") {
    const orgTypeMap: Record<string, "NGO" | "Hospital"> = {
      ORGTYPE_NGO: "NGO",
      ORGTYPE_Hospital: "Hospital",
      ngo: "NGO",
      hospital: "Hospital",
    };
    const orgType = orgTypeMap[input] ?? orgTypeMap[lower];
    if (!orgType) {
      await sendOrgTypeMenu(phone);
      return;
    }
    await saveSession(phone, "ngo_name", { org_type: orgType });
    await sendPromptWithNavigation(phone, `Enter the ${orgType} name.`);
    return;
  }
  if (step === "ngo_name") {
    await saveSession(phone, "ngo_contact_person", { ...data, ngo_name: input });
    await sendPromptWithNavigation(phone, "Enter the contact person's full name.");
    return;
  }
  if (step === "ngo_contact_person") {
    await saveSession(phone, "ngo_phone", { ...data, contact_person: input });
    await sendPromptWithNavigation(phone, "Enter phone with country code, or type SAME.");
    return;
  }
  if (step === "ngo_phone") {
    const ngoPhone = lower === "same" ? normalizedPhone : `+${digitsOnly(input)}`;
    await saveSession(phone, "ngo_city", { ...data, ngo_phone });
    await sendPromptWithNavigation(phone, `Enter the ${String(data.org_type ?? "organization")}'s city.`);
    return;
  }
  if (step === "ngo_city") {
    await saveSession(phone, "ngo_license", { ...data, city: input });
    await sendPromptWithNavigation(phone, "Enter registration / Darpan / blood-bank license number, or type SKIP.");
    return;
  }
  if (step === "ngo_license") {
    await saveSession(phone, "ngo_email", {
      ...data,
      license_or_reg_no: lower === "skip" ? null : input,
    });
    await sendPromptWithNavigation(phone, "Enter an email address, or type SKIP.");
    return;
  }
  if (step === "ngo_email") {
    const orgType = data.org_type === "Hospital" ? "Hospital" : "NGO";
    const inserted = await supabaseRequest("ngos", "POST", {
      org_type: orgType,
      ngo_name: data.ngo_name,
      contact_person: data.contact_person,
      phone: data.ngo_phone,
      city: data.city,
      license_or_reg_no: data.license_or_reg_no ?? null,
      email: lower === "skip" ? null : input,
      status: "pending_review",
    });
    const orgRow = inserted?.[0];
    if (orgRow?.id) {
      await notifyAdminsOfPartner(orgRow);
    }
    await clearSession(phone);
    await sendWhatsAppMessage(
      phone,
      `Thank you! *${String(data.ngo_name)}* (${orgType}) has been submitted for review.\nOnce approved by an admin, your number will receive verified partner access.\n\nReply MENU to return.`,
    );
    return;
  }

  if (step === "request_hospital") {
    await saveSession(phone, "request_hospital_phone", { hospital_name: input });
    await sendPromptWithNavigation(phone, "Enter the hospital's contact number with country code (e.g. 919876543210).");
    return;
  }
  if (step === "request_hospital_phone") {
    await saveSession(phone, "request_hospital_address", { ...data, hospital_phone: digitsOnly(input) });
    await sendPromptWithNavigation(phone, "Enter the hospital's full address.");
    return;
  }
  if (step === "request_hospital_address") {
    await saveSession(phone, "request_blood_group", { ...data, hospital_address: input });
    await sendBloodGroupMenu(phone, "request");
    return;
  }
  if (step === "request_blood_group") {
    if (!BLOOD_GROUPS.includes(input.toUpperCase())) {
      await sendBloodGroupMenu(phone, "request");
      return;
    }
    await saveSession(phone, "request_component", { ...data, blood_group: input.toUpperCase() });
    await sendComponentMenu(phone);
    return;
  }
  if (step === "request_component") {
    const comp = COMPONENTS.includes(input) ? input : "Whole Blood";
    await saveSession(phone, "request_units", { ...data, component_type: comp });
    await sendUnitsMenu(phone);
    return;
  }
  if (step === "request_units") {
    const units = Number(input);
    if (!Number.isInteger(units) || units < 1 || units > 5) {
      await sendUnitsMenu(phone);
      return;
    }
    await saveSession(phone, "request_city", { ...data, units });
    await sendPromptWithNavigation(phone, "Enter the city where blood is required.");
    return;
  }
  if (step === "request_city") {
    await saveSession(phone, "request_urgency", { ...data, city: input });
    await sendUrgencyMenu(phone);
    return;
  }
  if (step === "request_urgency") {
    const urgency = ["Normal", "Urgent", "Emergency"].find((u) => u.toLowerCase() === lower);
    if (!urgency) {
      await sendUrgencyMenu(phone);
      return;
    }
    const reqData = { ...data, urgency };
    await saveSession(phone, "request_confirm", reqData);
    await sendRequestConfirmation(
      phone,
      `Review your request:\nHospital: ${String(reqData.hospital_name)}\nBlood: ${String(reqData.blood_group)} (${String(reqData.component_type)})\nUnits: ${String(reqData.units)}\nCity: ${String(reqData.city)}\nUrgency: ${urgency}\n\nConfirm to submit.`,
    );
    return;
  }
  if (step === "request_confirm") {
    if (input !== "CONFIRM_REQUEST") {
      await sendRequestConfirmation(phone, "Please confirm or cancel using the buttons below.");
      return;
    }

    const blocked = await supabaseRequest(
      `blocked_requesters?phone=eq.${encodeURIComponent(normalizedPhone)}&select=phone&limit=1`,
    );
    if (blocked?.length) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "This number cannot submit blood requests. Please contact a licensed blood bank directly.");
      return;
    }

    const dupes = await supabaseRequest(
      `blood_requests?requester_phone=eq.${encodeURIComponent(normalizedPhone)}&blood_group=eq.${encodeURIComponent(String(data.blood_group))}&city=ilike.${encodeURIComponent(String(data.city))}&status=eq.Pending&select=id,created_at&limit=5`,
    );
    const recentDupe = (dupes ?? []).find((r: any) =>
      r.created_at && (Date.now() - new Date(r.created_at).getTime()) < DUPLICATE_WINDOW_HOURS * 60 * 60 * 1000
    );
    if (recentDupe) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, `An identical open request (${String(recentDupe.id).slice(0, 8)}) already exists. Use option 4 to view or close it.`);
      return;
    }

    const trusted = await supabaseRequest(
      `authorized_verifiers?phone=eq.${encodeURIComponent(normalizedPhone)}&select=org_name&limit=1`,
    );
    const isVerifiedSource = Boolean(trusted?.length);

    const created = await supabaseRequest("blood_requests", "POST", {
      hospital_name: data.hospital_name,
      hospital_phone: data.hospital_phone,
      hospital_address: data.hospital_address,
      blood_group: data.blood_group,
      component_type: data.component_type ?? "Whole Blood",
      units: data.units,
      units_pledged: 0,
      city: data.city,
      urgency: data.urgency,
      status: isVerifiedSource ? "Pending" : "Awaiting_Verification",
      verified_source: isVerifiedSource,
      verified_by_org: isVerifiedSource ? String(trusted[0].org_name) : null,
      otp_verified: isVerifiedSource,
      requester_phone: normalizedPhone,
    });
    const reqObj = created?.[0];
    const shortId = reqObj?.id ? String(reqObj.id).slice(0, 8) : "Submitted";

    if (!isVerifiedSource && reqObj?.id) {
      await saveSession(phone, "request_prescription", {
        ...data,
        active_request_id: String(reqObj.id),
      });
      await sendPromptWithNavigation(
        phone,
        `Request *${shortId}* logged.\n\nStep 1/2: Please upload a *clear photo of the doctor's prescription* or hospital requisition slip to proceed to OTP verification.`,
      );
      return;
    }

    await clearSession(phone);
    let matchResult = { matched: 0, notified: 0 };
    if (reqObj?.id) {
      try {
        matchResult = await notifyMatchingDonors(reqObj);
      } catch (e) {
        console.error("Matching failed:", e);
      }
    }
    const shareLink = reqObj?.id
      ? `\n\nShare to local groups:\n${buildShareableAppealLink(String(reqObj.id), String(data.blood_group), String(data.city))}`
      : "";

    await sendWhatsAppMessage(
      phone,
      `Verified request submitted ❤️\nID: ${shortId}\nMatched: ${matchResult.matched}\nAlerts sent: ${matchResult.notified}${shareLink}\n\nNote: Coordination aid only. Licensed blood banks verify all donations.\nReply CLOSE ${shortId} once fulfilled.`,
    );
    return;
  }

  if (step === "request_prescription") {
    await sendPromptWithNavigation(
      phone,
      "Please send a *photo/image* of the doctor's prescription or hospital requisition slip to continue (or tap Cancel).",
    );
    return;
  }

  if (step === "request_verify_otp") {
    const code = digitsOnly(input);
    const requestId = String(data.active_request_id ?? "");
    if (!requestId) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "No active request found. Reply MENU to restart.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      await sendPromptWithNavigation(phone, "Please reply with the exact 6-digit OTP code sent above.");
      return;
    }

    const rows = await supabaseRequest(
      `blood_requests?id=eq.${encodeURIComponent(requestId)}&select=id,hospital_name,blood_group,component_type,units,city,urgency,requester_phone,otp_code,otp_expires_at&limit=1`,
    );
    const reqObj = rows?.[0];
    if (!reqObj) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "Request not found. Reply MENU to restart.");
      return;
    }

    const expired = !reqObj.otp_expires_at || new Date(reqObj.otp_expires_at).getTime() < Date.now();
    if (expired) {
      await saveSession(phone, "request_prescription", { ...data, active_request_id: requestId });
      await sendPromptWithNavigation(phone, "That OTP expired. Please resend the prescription photo to generate a fresh code.");
      return;
    }

    if (code !== String(reqObj.otp_code ?? "")) {
      await sendPromptWithNavigation(phone, "Incorrect OTP. Please reply with the exact 6-digit code.");
      return;
    }

    await supabaseRequest(`blood_requests?id=eq.${encodeURIComponent(requestId)}`, "PATCH", {
      otp_verified: true,
      otp_code: null,
      verified_source: true,
      status: "Pending",
    });

    await clearSession(phone);
    let matchResult = { matched: 0, notified: 0 };
    try {
      matchResult = await notifyMatchingDonors(reqObj);
    } catch (e) {
      console.error("Matching failed after OTP:", e);
    }

    const shortId = requestId.slice(0, 8);
    const bankText = await getHelplinesText(normalizeCity(reqObj.city));
    const shareLink = `\n\nShare to local groups:\n${buildShareableAppealLink(requestId, String(reqObj.blood_group), String(reqObj.city))}`;

    await sendWhatsAppMessage(
      phone,
      `OTP Verified! ❤️\nRequest ID: ${shortId}\nMatched: ${matchResult.matched}\nAlerts sent: ${matchResult.notified}${shareLink}${bankText}\n\nReply CLOSE ${shortId} once fulfilled.`,
    );
    return;
  }

  if (step === "find_blood_group") {
    if (!BLOOD_GROUPS.includes(input.toUpperCase())) {
      await sendBloodGroupMenu(phone, "search");
      return;
    }
    await saveSession(phone, "find_city", { blood_group: input.toUpperCase() });
    await sendPromptWithNavigation(phone, "Enter the city where you need blood.");
    return;
  }
  if (step === "find_city") {
    const bg = String(data.blood_group ?? "").toUpperCase();
    const rows = await supabaseRequest(
      `donors?blood_group=eq.${encodeURIComponent(bg)}&available=eq.true&select=full_name,city,next_eligible_date,verification_status&limit=2000`,
    );
    const today = new Date().toISOString().slice(0, 10);
    const targetCity = normalizeCity(input);
    const matches = (rows ?? []).filter((d: any) =>
      normalizeCity(d.city) === targetCity && (!d.next_eligible_date || d.next_eligible_date <= today)
    );
    await clearSession(phone);
    if (!matches.length) {
      const compatible = (RBC_COMPATIBLE_DONORS[bg] ?? [bg]).join(", ");
      const compatNote = `\n\nBlood-group note: For packed RBCs, a licensed blood bank may also cross-match: ${compatible}.`;
      const bankText = await getHelplinesText(targetCity);
      await sendWhatsAppMessage(phone, `No available ${bg} donors found in ${input.trim()}.${compatNote}${bankText}\n\nReply MENU to return.`);
      return;
    }
    const masked = matches
      .slice(0, 20)
      .map((d: any, i: number) => `${i + 1}. ${maskDonorName(d.full_name)} ${d.verification_status === "digilocker_verified" ? "✅" : "(Unverified)"}`)
      .join("\n");
    await sendWhatsAppMessage(phone, `Found ${matches.length} available ${bg} donor(s) in ${input.trim()}:\n\n${masked}\n\nNames are masked for privacy. Submit a Blood Request (option 3) to alert matched donors.\nReply MENU to return.`);
    return;
  }

  if (step === "donor_name") {
    await saveSession(phone, "donor_age", { ...data, full_name: input });
    await sendPromptWithNavigation(phone, "Enter your age in completed years (18–65).");
    return;
  }
  if (step === "donor_age") {
    const age = Number(input);
    if (!Number.isInteger(age) || age < 18 || age > 65) {
      await sendPromptWithNavigation(phone, "Please enter an age between 18 and 65.");
      return;
    }
    await saveSession(phone, "donor_gender", { ...data, age });
    await sendGenderMenu(phone);
    return;
  }
  if (step === "donor_gender") {
    const genderMap: Record<string, string> = {
      GENDER_Male: "Male",
      GENDER_Female: "Female",
      GENDER_Other: "Other",
      male: "Male",
      female: "Female",
      other: "Other",
    };
    const gender = genderMap[input] ?? genderMap[lower];
    if (!gender) {
      await sendGenderMenu(phone);
      return;
    }
    await saveSession(phone, "donor_blood_group", { ...data, gender });
    await sendBloodGroupMenu(phone, "register");
    return;
  }
  if (step === "donor_blood_group") {
    if (!BLOOD_GROUPS.includes(input.toUpperCase())) {
      await sendBloodGroupMenu(phone, "register");
      return;
    }
    await saveSession(phone, "donor_city", { ...data, blood_group: input.toUpperCase() });
    await sendPromptWithNavigation(phone, "Enter your 6-digit Indian PIN code (e.g. 442401).");
    return;
  }
  if (step === "donor_city") {
    const pinInfo = await lookupPincode(input);
    if (!pinInfo) {
      await sendPromptWithNavigation(
        phone,
        "Please enter a valid 6-digit Indian PIN code (for example, 442401 for Chandrapur).",
      );
      return;
    }

    const donor = {
      full_name: data.full_name,
      age: data.age,
      gender: data.gender ?? "Other",
      blood_group: data.blood_group,
      city: pinInfo.district,
      pincode: pinInfo.pincode,
      phone: normalizedPhone,
      available: true,
      opt_in_at: new Date().toISOString(),
      opt_in_source: "whatsapp",
      preferred_language: savedLanguage,
      outreach_opt_in: true,
      is_phone_verified: true,
      data_source: "whatsapp_bot",
      id_verification_status: "whatsapp_phone_verified",
      verification_status: "unverified",
      id_verified_at: new Date().toISOString(),
    };

    const existing = await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalizedPhone)}&select=id&limit=1`);
    if (existing?.length) {
      await supabaseRequest(`donors?id=eq.${encodeURIComponent(String(existing[0].id))}`, "PATCH", donor);
    } else {
      await supabaseRequest("donors", "POST", donor);
    }

    const cooldown = getCooldownDaysForGender(donor.gender);
    await clearSession(phone);
    await sendWhatsAppMessage(
      phone,
      `You are registered as an *Unverified Donor*! ❤️\n\n` +
        `• Blood Group: *${String(data.blood_group)}* (${donor.gender})\n` +
        `• Location: *${pinInfo.district}, ${pinInfo.state} (${pinInfo.pincode})*\n` +
        `• Post-Donation Cooldown: *${cooldown.label}*\n\n` +
        `You will receive matching emergency alerts. To get the Verified Donor badge anytime later, reply VERIFY_DIGILOCKER or choose it from the menu.`,
    );
    await sendMainMenu(phone);
    return;
  }
  if (step === "donor_verify_otp") {
    const code = digitsOnly(input);
    if (!/^\d{6}$/.test(code)) {
      await sendPromptWithNavigation(phone, "Please enter the 6-digit code sent to your WhatsApp.");
      return;
    }

    const rows = await supabaseRequest(
      `phone_otps?phone=eq.${encodeURIComponent(normalizedPhone)}&select=phone,code_hash,expires_at,attempts&limit=1`,
    );
    const otpRow = rows?.[0];
    if (!otpRow) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "No active code found. Reply MENU to restart.");
      return;
    }

    if (new Date(otpRow.expires_at).getTime() < Date.now()) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "That code has expired. Reply MENU and register again to get a fresh code.");
      return;
    }

    if (Number(otpRow.attempts ?? 0) >= 5) {
      await clearSession(phone);
      await sendWhatsAppMessage(phone, "Too many incorrect attempts. Please try again later via MENU.");
      return;
    }

    const enteredHash = await sha256Hex(`${normalizedPhone}:${code}`);
    if (enteredHash !== otpRow.code_hash) {
      await supabaseRequest(`phone_otps?phone=eq.${encodeURIComponent(normalizedPhone)}`, "PATCH", {
        attempts: Number(otpRow.attempts ?? 0) + 1,
      });
      await sendPromptWithNavigation(phone, "Incorrect code. Please try again.");
      return;
    }

    await supabaseRequest(`phone_otps?phone=eq.${encodeURIComponent(normalizedPhone)}`, "PATCH", {
      verified_at: new Date().toISOString(),
    });
    await supabaseRequest(`donors?phone=eq.${encodeURIComponent(normalizedPhone)}`, "PATCH", {
      id_verification_status: "otp_phone_verified",
      id_verified_at: new Date().toISOString(),
    });

    await clearSession(phone);
    await sendWhatsAppMessage(
      phone,
      `Verified! ❤️\nYour donor profile for ${String(data.city)} is now active and phone-verified. Type STOP anytime to pause alerts. Licensed blood banks always perform final eligibility checks.\n\nReply MENU to return.`,
    );
    return;
  }

  await clearSession(phone);
  await sendWhatsAppMessage(phone, "Your session was reset.");
  await sendMainMenu(phone);
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token === VERIFY_TOKEN && challenge) {
      return new Response(challenge, { status: 200 });
    }
    return new Response("Verification failed", { status: 403 });
  }

  if (req.method === "POST" && url.pathname.endsWith("/escalate")) {
    if (!ESCALATION_CRON_SECRET || req.headers.get("x-cron-secret") !== ESCALATION_CRON_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }
    const result = await escalateStaleRequestsAfter6Hours();
    return jsonResponse({ ok: true, ...result });
  }

  if (req.method === "POST" && url.pathname.endsWith("/verify-donation")) {
    if (!QR_SIGNING_SECRET || req.headers.get("x-cron-secret") !== QR_SIGNING_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }
    const body = await req.json();
    const requesterPhone = String(body?.requester_phone ?? "");
    if (!digitsOnly(requesterPhone)) {
      return jsonResponse({ ok: false, error: "requester_phone is required for request QR verification." }, 400);
    }
    const result = await verifyDonationByRequesterQr({
      qrPayload: String(body?.qr_payload ?? ""),
      requesterPhone,
      unitsDonated: Number(body?.units_donated ?? 1),
    });
    return jsonResponse(result, result.status);
  }

  if (req.method === "POST") {
    try {
      const rawBody = await req.text();
      const validSig = await verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"));
      if (!validSig) {
        console.warn("Rejected webhook with invalid Meta signature");
        return new Response("Invalid signature", { status: 401 });
      }

      const body = JSON.parse(rawBody);
      const value = body.entry?.[0]?.changes?.[0]?.value;
      const messages = value?.messages ?? [];
      if (!messages.length) return new Response("EVENT_RECEIVED", { status: 200 });

      for (const message of messages) {
        const sender = digitsOnly(message.from);
        if (!sender) continue;
        try {
          if (message.type === "image" && message.image?.id) {
            const session = await getSession(sender);
            if (session?.current_step === "request_scan_qr") {
              const decoded = await decodeQrFromWhatsAppMedia(String(message.image.id));
              if (!decoded) {
                await sendPromptWithNavigation(
                  sender,
                  "Could not read a QR code from that photo. Please send a clearer QR image or paste the `LIFELINE_REQ_QR:...` token.",
                );
                continue;
              }
              await processRequesterQrScan(sender, decoded);
              continue;
            }
            if (session?.current_step === "request_prescription" && session.session_data?.active_request_id) {
              await handleRequestPrescriptionImage(
                sender,
                String(message.image.id),
                String(session.session_data.active_request_id),
                session.session_data,
              );
            } else {
              await handleCampRegisterImage(
                sender,
                String(message.image.id),
                String(message.image.caption ?? "").trim(),
              );
            }
            continue;
          }
          const text = cleanText(message);
          await handleMessage(sender, text);
        } catch (err) {
          await sendWhatsAppMessage(sender, `DEBUG ERROR: ${String(err)}`);
        }
      }
      return new Response("EVENT_RECEIVED", { status: 200 });
    } catch (error) {
      console.error("Webhook error:", error);
      return new Response("EVENT_RECEIVED", { status: 200 });
    }
  }

  return new Response("Method not allowed", { status: 405 });
});
