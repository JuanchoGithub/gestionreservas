import { getConfig } from "@/lib/env";

export type AlertSeverity = "info" | "warning" | "error";

export interface Alert {
  severity: AlertSeverity;
  title: string;
  lines?: string[];
  url?: string;
  /** Stable key used to throttle repeated alerts inside one sync run. */
  key?: string;
}

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  info: "INFO",
  warning: "ADVERTENCIA",
  error: "ERROR",
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const sentKeys = new Set<string>();

/**
 * Fan-out for operational alerts. Never throws: a broken notifier must not
 * abort a sync that has already written its state.
 */
export async function notify(alert: Alert): Promise<void> {
  if (alert.key) {
    if (sentKeys.has(alert.key)) return;
    sentKeys.add(alert.key);
  }

  const body = [alert.title, ...(alert.lines ?? [])].join("\n");
  console[alert.severity === "error" ? "error" : "log"](`[alert:${alert.severity}] ${body}`);

  const telegram = getConfig().telegram;
  if (!telegram) return;

  const text = [
    `<b>${escapeHtml(SEVERITY_LABEL[alert.severity])} · ${escapeHtml(alert.title)}</b>`,
    ...(alert.lines ?? []).map(escapeHtml),
    ...(alert.url ? [`<a href="${escapeHtml(alert.url)}">Abrir panel</a>`] : []),
  ].join("\n");

  try {
    const response = await fetch(`https://api.telegram.org/bot${telegram.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: telegram.chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`[notify] Telegram responded ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
  } catch (error) {
    console.error("[notify] Telegram delivery failed", error);
  }
}

/** Reset the in-run alert throttle (tests only). */
export function resetAlertThrottle(): void {
  sentKeys.clear();
}
