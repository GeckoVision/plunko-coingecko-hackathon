import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { safeNext } from "../lib/navigation";
import { makeSession, type SessionMethod } from "../lib/state/session";
import { canExportAccount } from "../lib/wallet/wallet-source";
import { ASK_QUESTIONS } from "../shared/ask";
import { EXPORT_COPY, EXPORT_ROUTE, EXPORT_WEB_URL } from "../shared/export-account";
import { PLUNKO_SITE_URL } from "../shared/site";
import { WHO_DOES_WHAT } from "../shared/who-does-what";
import { BANNED, EXCLAMATION, VOICE_BANNED, withoutComments } from "./helpers/copy-rules";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const ADDRESS = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const NOW = 1_765_000_000_000;

// Every file the export flow lives in: none may hold, log or copy the key itself.
const FLOW_FILES = ["app/me/export.tsx", "components/kobby/secure-export.tsx", "components/kobby/secure-export.native.tsx", "shared/export-account.ts"];

describe("Export my account: who sees the row", () => {
  it("shows it for a Google, email or Apple session with an address", () => {
    for (const method of ["google", "email", "apple"] as SessionMethod[]) {
      expect(canExportAccount(makeSession(method, ADDRESS, NOW), NOW), method).toBe(true);
    }
  });

  it("hides it for a wallet app, the preview, no session, no address or an expired session", () => {
    expect(canExportAccount(makeSession("wallet", ADDRESS, NOW), NOW)).toBe(false);
    expect(canExportAccount(makeSession("preview", null, NOW), NOW)).toBe(false);
    expect(canExportAccount(null, NOW)).toBe(false);
    expect(canExportAccount(makeSession("google", null, NOW), NOW)).toBe(false);
    expect(canExportAccount(makeSession("google", ADDRESS, NOW - 31 * 24 * 60 * 60 * 1000), NOW)).toBe(false);
  });

  it("the Me tab draws the row only behind canExportAccount and opens the export route", () => {
    const me = withoutComments(read("app/(tabs)/me.tsx"));
    const gate = me.indexOf("canExportAccount(session) ? (");
    const row = me.indexOf("label={copy.moneyMove.accountExport.row}");
    expect(gate).toBeGreaterThan(-1);
    expect(row).toBeGreaterThan(gate);
    expect(me.slice(gate, row + 200)).toContain("router.push(EXPORT_ROUTE)");
    expect(me.match(/accountExport\.row/g)?.length).toBe(1);
  });
});

describe("Export my account: the screen", () => {
  const screen = withoutComments(read("app/me/export.tsx"));

  it("is a real route, and the web address is the same route on Plunko's site", () => {
    expect(existsSync(join(root, `app${EXPORT_ROUTE}.tsx`))).toBe(true);
    expect(safeNext(EXPORT_ROUTE)).toBe(EXPORT_ROUTE);
    expect(EXPORT_WEB_URL).toBe(`${PLUNKO_SITE_URL}/me/export`);
  });

  it("puts the warning and the I understand box before Coinbase's export, which mounts only once ticked", () => {
    const warning = screen.indexOf("{EXPORT_COPY.warning}");
    const box = screen.indexOf('accessibilityRole="checkbox"');
    const gate = screen.indexOf("{understood ? (");
    const exporter = screen.indexOf("<SecureExport />");
    expect(warning).toBeGreaterThan(-1);
    expect(box).toBeGreaterThan(warning);
    expect(gate).toBeGreaterThan(box);
    expect(exporter).toBeGreaterThan(gate);
    expect(screen.match(/<SecureExport \/>/g)?.length).toBe(1);
    expect(screen).toMatch(/useState\(false\)/);
    expect(screen).toMatch(/accessibilityState=\{\{ checked: understood \}\}/);
  });

  it("offers the export only to a sign-in account", () => {
    expect(screen).toMatch(/const allowed = canExportAccount\(session\)/);
    expect(screen.indexOf("allowed ? (")).toBeLessThan(screen.indexOf("{EXPORT_COPY.warning}"));
  });

  it("says the warning the founder wrote", () => {
    expect(EXPORT_COPY.warning).toBe(
      "This copies your account's secret key. Anyone with it can take your money. Plunko never sees it. Use it only to move your account to a wallet app like Phantom or Solflare.",
    );
    expect(EXPORT_COPY.understand).toBe("I understand");
  });
});

describe("Export my account: the key never passes through Plunko", () => {
  it("no flow file logs, copies, stores, sends or listens for messages", () => {
    for (const file of FLOW_FILES) {
      const source = withoutComments(read(file));
      expect(source, file).not.toMatch(/console\./);
      expect(source, file).not.toMatch(/\bClipboard\b|expo-clipboard|navigator\.clipboard|setStringAsync|writeText/);
      expect(source, file).not.toMatch(/AsyncStorage|SecureStore|localStorage|sessionStorage/);
      expect(source, file).not.toMatch(/addEventListener|onMessage|postMessage/);
      expect(source, file).not.toMatch(/fetch\(|track\(|analytics|sendEvent/i);
      expect(source, file).not.toMatch(/privateKey|secretKey|exportAccount/);
    }
  });

  it("the web export reads only Coinbase's status word, never its message, into Plunko", () => {
    const web = withoutComments(read("components/kobby/secure-export.tsx"));
    expect(web).toMatch(/useSolanaKeyExportIframe\(/);
    expect(web).toMatch(/const \{ status \} = useSolanaKeyExportIframe/);
    expect(web).not.toMatch(/\bmessage\b/);
    expect(web).not.toMatch(/useState/);
    expect(web).toMatch(/action: "copy"/);
    expect(web).not.toMatch(/eject/i);
  });

  it("the phone never renders Coinbase's iframe in a WebView: it opens the web page in the browser", () => {
    const native = withoutComments(read("components/kobby/secure-export.native.tsx"));
    expect(native).not.toMatch(/react-native-webview|WebView|secure-wallet\.cdp\.coinbase\.com/);
    expect(native).toMatch(/openBrowserAsync\(EXPORT_WEB_URL\)/);
    expect(EXPORT_WEB_URL).not.toMatch(/[?#]/);
  });
});

describe("Export my account: Ask Plunko and Who does what say it", () => {
  it("question 11 names the export and opens its route", () => {
    const closes = ASK_QUESTIONS.find((item) => item.id === "closes");
    expect(closes?.a).toMatch(/Export my account/);
    expect(closes?.a).toMatch(/Phantom or Solflare/);
    expect(closes?.action.href).toBe(EXPORT_ROUTE);
  });

  it("the Coinbase row says the key can be exported", () => {
    const coinbase = WHO_DOES_WHAT.find((row) => row.who === "Coinbase");
    expect(coinbase?.does).toMatch(/export its key/);
  });
});

describe("Export my account: copy rules", () => {
  it("no banned word and no exclamation mark", () => {
    const texts = Object.values(EXPORT_COPY).flat();
    for (const text of texts) {
      for (const rule of [...BANNED, ...VOICE_BANNED]) expect(text, `${text} vs ${rule}`).not.toMatch(rule);
      expect(text, text).not.toContain("!");
    }
    for (const file of FLOW_FILES) {
      const source = withoutComments(read(file));
      for (const rule of [...BANNED, ...VOICE_BANNED]) expect(source, `${file} ${rule}`).not.toMatch(rule);
      expect(source, file).not.toMatch(EXCLAMATION);
    }
  });
});
