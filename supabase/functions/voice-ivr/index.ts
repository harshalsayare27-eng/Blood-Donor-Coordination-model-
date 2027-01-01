// ============================================================
// LIFELINE — MULTILINGUAL VOICE IVR (voice-ivr/index.ts)
// Supports: English (en), Hindi (hi), Marathi (mr)
// Scoped strictly to: Register Donor, Browse Requests, Accept Request
// (Blood request creation is intentionally excluded from voice line)
// ============================================================

const SUPABASE_URL = Deno.env.get("LIFELINE_SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("LIFELINE_SERVICE_ROLE_KEY") ?? "";
const ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const API_VERSION = "v24.0";

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

type Lang = "en" | "hi" | "mr";

const PROMPTS: Record<Lang, Record<string, string>> = {
  en: {
    menu: "Welcome to Lifeline Blood Coordination. Press 1 to register as a blood donor. Press 2 to browse open blood requests. Press 3 to accept a blood request.",
    noInput: "No input received. Goodbye.",
    regAge: "Donor registration. Please say your full name, or enter your age in years between 18 and 65.",
    noDonor: "No donor profile found for your number. Call back and press 1 to register first.",
    noRequests: "No open matching requests found in your city right now. Goodbye.",
    regGender: "Press 1 for Male, 2 for Female, or 3 for Other.",
    regBg: "Select blood group. Press 1 A positive, 2 A negative, 3 B positive, 4 B negative, 5 AB positive, 6 AB negative, 7 O positive, 8 O negative.",
    regPin: "Enter your 6 digit Indian PIN code on the keypad.",
    badAge: "Age must be between 18 and 65. Please call back to try again.",
    badPin: "Could not verify that PIN code. Please call back and try again.",
    regDone: "Registration complete. Thank you for joining Lifeline.",
    cancel: "Cancelled. Goodbye.",
    closed: "This request is already closed. Thank you for calling.",
    accepted: "Thank you. Your acceptance is recorded. Please coordinate with the licensed blood bank.",
  },
  hi: {
    menu: "लाइफलाइन रक्त समन्वय में आपका स्वागत है। रक्तदाता के रूप में पंजीकरण के लिए 1 दबाएं। खुली रक्त मांगें सुनने के लिए 2 दबाएं। रक्त मांग स्वीकार करने के लिए 3 दबाएं।",
    noInput: "कोई इनपुट नहीं मिला। धन्यवाद।",
    regAge: "रक्तदाता पंजीकरण। कृपया अपना पूरा नाम बोलें, या 18 से 65 के बीच अपनी उम्र दबाएं।",
    noDonor: "आपके नंबर के लिए कोई रक्तदाता प्रोफाइल नहीं मिली। पहले 1 दबाकर पंजीकरण करें।",
    noRequests: "आपके शहर में अभी कोई खुली मांग नहीं है। धन्यवाद।",
    regGender: "पुरुष के लिए 1, महिला के लिए 2, या अन्य के लिए 3 दबाएं।",
    regBg: "रक्त समूह चुनें। 1 ए पॉजिटिव, 2 ए नेगेटिव, 3 बी पॉजिटिव, 4 बी नेगेटिव, 5 एबी पॉजिटिव, 6 एबी नेगेटिव, 7 ओ पॉजिटिव, 8 ओ नेगेटिव।",
    regPin: "अपना 6 अंकों का पिन कोड कीपैड पर दर्ज करें।",
    badAge: "उम्र 18 से 65 वर्ष के बीच होनी चाहिए। कृपया दोबारा कॉल करें।",
    badPin: "यह पिन कोड सत्यापित नहीं हो सका। कृपया दोबारा कॉल करें।",
    regDone: "पंजीकरण पूरा हुआ। लाइफलाइन से जुड़ने के लिए धन्यवाद।",
    cancel: "रद्द किया गया। धन्यवाद।",
    closed: "यह मांग पहले ही बंद हो चुकी है। कॉल करने के लिए धन्यवाद।",
    accepted: "धन्यवाद। आपकी स्वीकृति दर्ज कर ली गई है। कृपया लाइसेंस प्राप्त ब्लड बैंक से संपर्क करें।",
  },
  mr: {
    menu: "लाईफलाईन रक्त समन्वयामध्ये आपले स्वागत आहे. रक्तदाता नोंदणीसाठी 1 दाबा. सुरू असलेल्या रक्त मागण्या ऐकण्यासाठी 2 दाबा. रक्त मागणी स्वीकारण्यासाठी 3 दाबा.",
    noInput: "कोणतेही इनपुट मिळाले नाही. धन्यवाद.",
    regAge: "रक्तदाता नोंदणी. कृपया तुमचे पूर्ण नाव सांगा, किंवा 18 ते 65 दरम्यान तुमचे वय दाबा.",
    noDonor: "तुमच्या नंबरसाठी कोणतीही रक्तदाता नोंदणी आढळली नाही. आधी 1 दाबून नोंदणी करा.",
    noRequests: "तुमच्या शहरात सध्या कोणतीही खुली मागणी नाही. धन्यवाद.",
    regGender: "पुरुषासाठी 1, महिलेसाठी 2, किंवा इतरासाठी 3 दाबा.",
    regBg: "रक्तगट निवडा. 1 ए पॉझिटिव्ह, 2 ए निगेटिव्ह, 3 बी पॉझिटिव्ह, 4 बी निगेटिव्ह, 5 एबी पॉझिटिव्ह, 6 एबी निगेटिव्ह, 7 ओ पॉझिटिव्ह, 8 ओ निगेटिव्ह.",
    regPin: "तुमचा 6 अंकी पिन कोड कीपॅडवर दाबा.",
    badAge: "वय 18 ते 65 वर्षांच्या दरम्यान असावे. कृपया पुन्हा कॉल करा.",
    badPin: "हा पिन कोड तपासता आला नाही. कृपया पुन्हा कॉल करा.",
    regDone: "नोंदणी पूर्ण झाली. लाईफलाईनमध्ये सहभागी झाल्याबद्दल धन्यवाद.",
    cancel: "रद्द केले. धन्यवाद.",
    closed: "ही मागणी आधीच बंद झाली आहे. कॉल केल्याबद्दल धन्यवाद.",
    accepted: "धन्यवाद. तुमची स्वीकृती नोंदवली आहे. कृपया परवानाधारक ब्लड बँकेशी संपर्क साधा.",
  },
};

function twiml(xml: string, status = 200) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${xml}</Response>`, {
    status,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

function say(lang: Lang, text: string): string {
  const voice = lang === "en" ? "Polly.Aditi" : "Polly.Aditi";
  const locale = lang === "en" ? "en-IN" : "hi-IN";
  return `<Say voice="${voice}" language="${locale}">${escapeXml(text)}</Say>`;
}

function parseLang(raw: string | null): Lang {
  return raw === "hi" || raw === "mr" ? raw : "en";
}

function digitsOnly(v: unknown): string {
  return String(v ?? "").replace(/[^0-9]/g, "");
}

function normalizeCity(v: unknown): string {
  return String(v ?? "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function escapeXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sb(path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : "return=minimal",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function notifyRequesterWhatsApp(request: any, donorPhone: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID || !request?.requester_phone) return;
  const to = digitsOnly(request.requester_phone);
  if (!to) return;
  await fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: {
        body: `Voice IVR Update: A donor (${donorPhone}) accepted your ${request.blood_group} request at ${request.hospital_name} (${request.id.slice(0, 8)}).`,
      },
    }),
  }).catch(() => {});
}

async function lookupPin(pinRaw: string) {
  const pin = digitsOnly(pinRaw);
  if (!/^\d{6}$/.test(pin)) return null;
  const cached = await sb(`pincode_cache?pincode=eq.${pin}&select=pincode,district,state&limit=1`);
  if (cached?.[0]) return cached[0];
  const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
  const json = await res.json();
  const po = json?.[0]?.Status === "Success" ? json[0].PostOffice?.[0] : null;
  if (!po) return null;
  const record = { pincode: pin, district: String(po.District), state: String(po.State), post_office: String(po.Name) };
  await sb("pincode_cache?on_conflict=pincode", "POST", record);
  return record;
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const stage = url.searchParams.get("stage") ?? "root";
  const lang = parseLang(url.searchParams.get("lang"));
  const p = PROMPTS[lang];

  const form = req.method === "POST" ? await req.formData() : new URLSearchParams();
  const caller = `+${digitsOnly(form.get("From") ?? url.searchParams.get("from") ?? "")}`;
  const digits = String(form.get("Digits") ?? "").trim();
  const speech = String(form.get("SpeechResult") ?? "").trim();

  if (stage === "root") {
    return twiml(
      `<Gather numDigits="1" action="?stage=lang_picked" method="POST" timeout="6">` +
        `<Say voice="Polly.Aditi" language="en-IN">Welcome to Lifeline. Press 1 for English.</Say>` +
        `<Say voice="Polly.Aditi" language="hi-IN">हिंदी के लिए 2 दबाएं।</Say>` +
        `<Say voice="Polly.Aditi" language="hi-IN">मराठीसाठी 3 दाबा।</Say>` +
      `</Gather>` +
      say("en", PROMPTS.en.noInput),
    );
  }

  if (stage === "lang_picked") {
    const chosen: Lang = digits === "2" ? "hi" : digits === "3" ? "mr" : "en";
    return twiml(
      `<Gather numDigits="1" action="?stage=menu&amp;lang=${chosen}" method="POST" timeout="6">` +
        say(chosen, PROMPTS[chosen].menu) +
      `</Gather>` +
      say(chosen, PROMPTS[chosen].noInput),
    );
  }

  if (stage === "menu") {
    if (digits === "1") {
      return twiml(
        `<Gather input="speech dtmf" numDigits="2" action="?stage=reg_age&amp;lang=${lang}" method="POST" speechTimeout="auto">` +
          say(lang, p.regAge) +
        `</Gather>`,
      );
    }

    if (digits === "2" || digits === "3") {
      const donors = await sb(`donors?phone=eq.${encodeURIComponent(caller)}&select=id,blood_group,city,available&limit=1`);
      const donor = donors?.[0];
      if (!donor) return twiml(say(lang, p.noDonor));

      const requests = await sb(
        `blood_requests?blood_group=eq.${encodeURIComponent(donor.blood_group)}&status=eq.Pending&select=id,hospital_name,city,units,urgency,requester_phone&order=created_at.desc&limit=5`,
      );
      const matching = (requests ?? []).filter((r: any) => normalizeCity(r.city) === normalizeCity(donor.city));
      if (!matching.length) return twiml(say(lang, p.noRequests));

      if (digits === "2") {
        const spoken = matching
          .map((r: any, i: number) => `${i + 1}: ${r.units} units ${r.blood_group}, ${r.hospital_name}, ${r.urgency}.`)
          .join(" ");
        return twiml(say(lang, spoken));
      }

      const target = matching[0];
      const prompt = lang === "hi"
        ? `${target.hospital_name} में ${target.units} यूनिट ${target.blood_group} की मांग है। स्वीकार करने के लिए 1 दबाएं या रद्द करने के लिए 2 दबाएं।`
        : lang === "mr"
        ? `${target.hospital_name} येथे ${target.units} युनिट ${target.blood_group} ची मागणी आहे. स्वीकारण्यासाठी 1 दाबा किंवा रद्द करण्यासाठी 2 दाबा.`
        : `Request at ${target.hospital_name} for ${target.units} units of ${target.blood_group}. Press 1 to accept, or 2 to cancel.`;

      return twiml(
        `<Gather numDigits="1" action="?stage=accept_confirm&amp;lang=${lang}&amp;reqId=${encodeURIComponent(target.id)}&amp;donorId=${encodeURIComponent(donor.id)}" method="POST" timeout="7">` +
          say(lang, prompt) +
        `</Gather>`,
      );
    }

    return twiml(`<Redirect method="POST">?stage=root</Redirect>`);
  }

  if (stage === "reg_age") {
    const name = speech || "Voice Donor";
    const ageMatch = digits.match(/\d+/);
    const age = ageMatch ? Number(ageMatch[0]) : 25;
    if (age < 18 || age > 65) return twiml(say(lang, p.badAge));
    return twiml(
      `<Gather numDigits="1" action="?stage=reg_gender&amp;lang=${lang}&amp;name=${encodeURIComponent(name)}&amp;age=${age}" method="POST">` +
        say(lang, p.regGender) +
      `</Gather>`,
    );
  }

  if (stage === "reg_gender") {
    const name = url.searchParams.get("name") ?? "Voice Donor";
    const age = Number(url.searchParams.get("age") ?? "25");
    const gender = digits === "1" ? "Male" : digits === "2" ? "Female" : "Other";
    return twiml(
      `<Gather numDigits="1" action="?stage=reg_bg&amp;lang=${lang}&amp;name=${encodeURIComponent(name)}&amp;age=${age}&amp;gender=${gender}" method="POST">` +
        say(lang, p.regBg) +
      `</Gather>`,
    );
  }

  if (stage === "reg_bg") {
    const name = url.searchParams.get("name") ?? "Voice Donor";
    const age = Number(url.searchParams.get("age") ?? "25");
    const gender = url.searchParams.get("gender") ?? "Other";
    const bg = BLOOD_GROUPS[Number(digits) - 1] ?? "O+";
    return twiml(
      `<Gather numDigits="6" action="?stage=reg_pin&amp;lang=${lang}&amp;name=${encodeURIComponent(name)}&amp;age=${age}&amp;gender=${gender}&amp;bg=${encodeURIComponent(bg)}" method="POST">` +
        say(lang, p.regPin) +
      `</Gather>`,
    );
  }

  if (stage === "reg_pin") {
    const pinInfo = await lookupPin(digits);
    if (!pinInfo) return twiml(say(lang, p.badPin));

    const name = url.searchParams.get("name") ?? "Voice Donor";
    const age = Number(url.searchParams.get("age") ?? "25");
    const gender = url.searchParams.get("gender") ?? "Other";
    const bg = url.searchParams.get("bg") ?? "O+";

    await sb("donors?on_conflict=phone", "POST", {
      full_name: name,
      age,
      gender,
      blood_group: bg,
      city: pinInfo.district,
      pincode: pinInfo.pincode,
      phone: caller,
      available: true,
      outreach_opt_in: true,
      opt_in_source: "voice_ivr",
      preferred_language: lang,
      verification_status: "voice_unverified",
    });

    return twiml(say(lang, p.regDone));
  }

  if (stage === "accept_confirm") {
    if (digits !== "1") return twiml(say(lang, p.cancel));
    const reqId = url.searchParams.get("reqId") ?? "";
    const donorId = url.searchParams.get("donorId") ?? "";
    const rpcRes = await sb("rpc/lifeline_record_donor_response", "POST", {
      p_request_id: reqId,
      p_donor_id: donorId,
      p_response: "Accepted",
    });
    const status = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    if (status === "closed") return twiml(say(lang, p.closed));

    await sb("donor_request_notifications?on_conflict=request_id,donor_id", "POST", {
      request_id: reqId,
      donor_id: donorId,
      recipient_phone: caller,
      status: "Accepted",
      response: "Accepted",
      responded_at: new Date().toISOString(),
    });
    const reqRows = await sb(`blood_requests?id=eq.${encodeURIComponent(reqId)}&select=id,hospital_name,blood_group,requester_phone&limit=1`);
    if (reqRows?.[0]) await notifyRequesterWhatsApp(reqRows[0], caller);

    return twiml(say(lang, p.accepted));
  }

  return twiml(say(lang, p.noInput));
});
