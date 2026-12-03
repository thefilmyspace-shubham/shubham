// Native bridge for the Day Planner app.
// Bundled by esbuild into www/bridge.js and exposed as window.Native.
import Anthropic from "@anthropic-ai/sdk";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { TextToSpeech } from "@capacitor-community/text-to-speech";

const isNative = Capacitor.isNativePlatform();

/* ---------------- Claude (optional, needs the user's API key) ---------------- */
function extractJson(text) {
  const start = text.search(/[\[{]/);
  if (start < 0) throw new Error("No JSON in reply");
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  const end = text.lastIndexOf(close);
  return JSON.parse(text.slice(start, end + 1));
}

async function askClaude(apiKey, prompt, effort) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort },
    messages: [{ role: "user", content: prompt }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined this request");
  let text = "";
  for (const block of response.content) {
    if (block.type === "text") text += block.text;
  }
  return extractJson(text);
}

function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) return "Your Claude API key was not accepted. Check it in Settings.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is busy. Try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError) return "No internet connection to Claude.";
  if (err instanceof Anthropic.APIError) return "Claude returned an error (" + err.status + ").";
  return err && err.message ? err.message : "Something went wrong.";
}

/* ---------------- Voice input ---------------- */
async function listen(language) {
  if (!isNative) throw new Error("Voice works in the Android app.");
  const { available } = await SpeechRecognition.available();
  if (!available) throw new Error("Speech recognition is not available on this phone. Install or update the Google app.");
  let perm = await SpeechRecognition.checkPermissions();
  if (perm.speechRecognition !== "granted") perm = await SpeechRecognition.requestPermissions();
  if (perm.speechRecognition !== "granted") throw new Error("Microphone permission was refused. Allow it in Android settings.");
  const result = await SpeechRecognition.start({
    language: language || "en-IN",
    maxResults: 1,
    prompt: "Bolo… (say a command)",
    popup: true,
    partialResults: false,
  });
  return (result.matches && result.matches[0]) || "";
}

/* ---------------- Voice output ---------------- */
async function speak(text, lang) {
  if (!isNative || !text) return;
  try {
    await TextToSpeech.stop();
    await TextToSpeech.speak({ text: String(text).slice(0, 600), lang: lang || "en-IN", rate: 1.0 });
  } catch (e) { /* speaking is optional */ }
}

/* ---------------- Reminders ---------------- */
async function notificationsAllowed(ask) {
  if (!isNative) return false;
  let p = await LocalNotifications.checkPermissions();
  if (p.display !== "granted" && ask) p = await LocalNotifications.requestPermissions();
  return p.display === "granted";
}

let channelReady = false;
async function ensureChannel() {
  if (channelReady) return;
  try {
    await LocalNotifications.createChannel({
      id: "planner",
      name: "Day planner reminders",
      description: "Routine blocks, meetings and screen-time alerts",
      importance: 4,
      vibration: true,
    });
  } catch (e) { /* older Android: no channels */ }
  channelReady = true;
}

// items: [{id:number, title, body, at:Date}]
async function scheduleReminders(items) {
  if (!(await notificationsAllowed(false))) return { scheduled: 0, allowed: false };
  await ensureChannel();
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) {
    await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  }
  const now = Date.now();
  const future = items.filter((i) => i.at.getTime() > now + 5000).slice(0, 60);
  if (!future.length) return { scheduled: 0, allowed: true };
  await LocalNotifications.schedule({
    notifications: future.map((i) => ({
      id: i.id,
      title: i.title,
      body: i.body,
      channelId: "planner",
      schedule: { at: i.at, allowWhileIdle: true },
    })),
  });
  return { scheduled: future.length, allowed: true };
}

async function exactAlarmStatus() {
  if (!isNative) return "n/a";
  try { const s = await LocalNotifications.checkExactNotificationSetting(); return s.exact_alarm; } catch (e) { return "n/a"; }
}
async function openExactAlarmSetting() {
  try { await LocalNotifications.changeExactNotificationSetting(); } catch (e) { /* not needed on this Android */ }
}

window.Native = {
  isNative,
  askClaude,
  describeError,
  listen,
  speak,
  notificationsAllowed,
  scheduleReminders,
  exactAlarmStatus,
  openExactAlarmSetting,
};
