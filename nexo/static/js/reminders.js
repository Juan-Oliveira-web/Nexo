// Lembretes da agenda.
//
// Limitação da primeira versão: os lembretes só disparam enquanto o Nexo estiver
// aberto em alguma aba do navegador. Lembretes com o app fechado exigem
// "Web Push" (service worker + servidor de notificações), previsto para depois.
import { api } from "./api.js";
import { addDays, fromISO, toast, todayISO } from "./ui.js";

let timer = null;
const KEY = "nexo-reminded";

const alreadyNotified = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { return new Set(); } };
const markNotified = (set) => { try { localStorage.setItem(KEY, JSON.stringify([...set].slice(-200))); } catch { /* sem armazenamento */ } };

export const notificationsSupported = () => "Notification" in window;
export const notificationsEnabled = () => notificationsSupported() && Notification.permission === "granted";
export async function enableNotifications() {
  if (!notificationsSupported()) return false;
  return (await Notification.requestPermission()) === "granted";
}

async function check() {
  const today = todayISO();
  let items;
  try {
    ({ items } = await api(`/api/appointments?from=${today}&to=${addDays(today, 1)}&today=${today}`));
  } catch { return; }
  const now = Date.now();
  const done = alreadyNotified();
  for (const item of items) {
    if (item.status !== "pendente" || item.remind_minutes === null || item.remind_minutes === undefined) continue;
    const when = fromISO(item.date);
    const [h, m] = (item.time || "08:00").split(":").map(Number); // sem horário: avisa às 8h
    when.setHours(h, m, 0, 0);
    const alertAt = when.getTime() - item.remind_minutes * 60_000;
    const key = `${item.id}@${item.date}${item.time || ""}${item.remind_minutes}`;
    // Dispara se já passou do horário do aviso, mas não há mais de 1 hora
    if (now >= alertAt && now - alertAt < 60 * 60_000 && !done.has(key)) {
      const text = `${item.time ? item.time + " · " : ""}${item.title}`;
      if (notificationsEnabled()) new Notification("Lembrete do Nexo", { body: text, icon: "/img/favicon.svg" });
      toast(`Lembrete: ${text}`, "info");
      done.add(key);
    }
  }
  markNotified(done);
}

export function startReminders() {
  stopReminders();
  check();
  timer = setInterval(check, 60_000); // verifica a cada minuto
}
export function stopReminders() { if (timer) clearInterval(timer); timer = null; }
