import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRICE_NEWS_CONFIG_KEY, PRICE_NEWS_STATE_KEY } from "../shared/price-news";
import { REMINDER_PREFS_KEY } from "../shared/reminders";

import { BACKUP_KEY_PREFIX, INITIAL_STATE, STORAGE_KEY, withReading, withReceipt, type KobbyState } from "../lib/state/kobby-state";
import { PLUNKO_KEYS, PLUNKO_KEY_PREFIXES, clearDeleted, deleteEverything, isPlunkoKey, markDeleted, wasJustDeleted, type DeleteDeps } from "../lib/state/reset";
import { LAST_METHOD_KEY } from "../lib/state/last-method";
import { SESSION_STORAGE_KEY, makeSession, serializeSession } from "../lib/state/session";
import { COMMITMENT_STORAGE_KEY } from "../shared/commitment";
import { ME_COPY } from "../shared/login-copy";
import { signedCommitment, testWallet } from "./helpers/badge-fakes";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** A phone's storage as a plain map, with the two calls the delete uses. */
function fakeStorage(seed: Record<string, string>) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getAllKeys: async () => [...map.keys()],
    multiRemove: async (keys: string[]) => {
      for (const key of keys) map.delete(key);
    },
  };
}

/** A phone that used everything: a goal, lessons, a deposit, a reading, moments, a signed promise, a session, a backup. */
function usedPhone() {
  const wallet = testWallet(9);
  let state: KobbyState = {
    ...INITIAL_STATE,
    onboarded: true,
    goal: "trip",
    goalName: "Lisbon",
    goalBy: "2027-06",
    target: 1500,
    completedLessons: ["swap-jar"],
    moments: ["backtest-seen", "first-signature", "first-deposit"],
    depositMonths: ["2026-12"],
    firstDepositDay: "2026-12-09",
  };
  state = withReceipt(state, { kind: "deposit", part: "steady", usd: 50, at: "2026-12-09T15:00:00.000Z", signature: "A".repeat(88) });
  state = withReading(state, { savedUsd: 50.07, vaultUsd: 35.07, tokensPerShare: "1.0412", outNowUsd: 50.07 }, "2026-12-09");
  const storage = fakeStorage({
    [STORAGE_KEY]: JSON.stringify(state),
    [`${BACKUP_KEY_PREFIX}1765300000000`]: '{"version":99,"goalName":"Lisbon"}',
    [COMMITMENT_STORAGE_KEY]: JSON.stringify(signedCommitment(wallet)),
    [SESSION_STORAGE_KEY]: serializeSession(makeSession("wallet", wallet.address, 1_765_300_000_000)),
    "other-lib:token": "not ours",
    "some-other-library": "not ours",
  });
  return { wallet, storage };
}

function deps(storage: DeleteDeps["storage"], calls: string[], overrides: Partial<DeleteDeps> = {}): DeleteDeps {
  return {
    storage,
    signOut: async () => void calls.push("signOut"),
    disconnect: async () => void calls.push("disconnect"),
    clearCache: () => void calls.push("clearCache"),
    ...overrides,
  };
}

describe("Delete my data: no Plunko key is left on the phone", () => {
  it("removes the state, its backups, the signed commitment and the session, and leaves other apps' keys alone", async () => {
    const { storage, wallet } = usedPhone();
    // Before: the wallet address is on the phone twice (the commitment and the session), the goal's name too.
    expect([...storage.map.values()].join("\n")).toContain(wallet.address);
    expect(storage.map.get(STORAGE_KEY)).toContain("Lisbon");
    const calls: string[] = [];
    const { removed } = await deleteEverything(deps(storage, calls));

    const left = [...storage.map.keys()];
    expect(left.filter((key) => /^kobby/i.test(key))).toEqual([]);
    expect(left.filter(isPlunkoKey)).toEqual([]);
    expect(left.sort()).toEqual(["other-lib:token", "some-other-library"]);
    for (const key of [STORAGE_KEY, COMMITMENT_STORAGE_KEY, SESSION_STORAGE_KEY, `${BACKUP_KEY_PREFIX}1765300000000`]) expect(removed, key).toContain(key);
    // Nothing that named the user or the wallet is left in what remains.
    const remaining = [...storage.map.values()].join("\n");
    expect(remaining).not.toContain(wallet.address);
    expect(remaining).not.toContain("Lisbon");
    expect(remaining).not.toContain("A".repeat(88));
  });

  it("disconnects the wallet, signs out and clears what was read, before the keys go", async () => {
    const { storage } = usedPhone();
    const calls: string[] = [];
    const tracked = { ...storage, multiRemove: async (keys: string[]) => (calls.push("multiRemove"), storage.multiRemove(keys)) };
    await deleteEverything(deps(tracked, calls));
    expect(calls).toEqual(["disconnect", "signOut", "clearCache", "multiRemove"]);
  });

  it("still removes everything when the wallet, the sign-out or the listing fails", async () => {
    const { storage } = usedPhone();
    const calls: string[] = [];
    const failing = deps(storage, calls, {
      disconnect: async () => {
        throw new Error("wallet gone");
      },
      signOut: async () => {
        throw new Error("no network");
      },
    });
    await deleteEverything(failing);
    expect([...storage.map.keys()].filter(isPlunkoKey)).toEqual([]);
    expect(calls).toEqual(["clearCache"]);

    // A storage that cannot list its keys: the three known keys are removed by name.
    const second = usedPhone().storage;
    const { removed } = await deleteEverything(deps({ ...second, getAllKeys: async () => Promise.reject(new Error("cannot list")) }, []));
    expect(removed.sort()).toEqual([...PLUNKO_KEYS].sort());
    for (const key of PLUNKO_KEYS) expect(second.map.has(key), key).toBe(false);
  });

  it("removes the sign-in screen's last-method hint, listed or not", async () => {
    for (const listing of [true, false]) {
      const storage = fakeStorage({ [LAST_METHOD_KEY]: "google", "other-app": "x" });
      const store = listing ? storage : { ...storage, getAllKeys: async () => Promise.reject(new Error("cannot list")) };
      await deleteEverything(deps(store, []));
      expect(storage.map.has(LAST_METHOD_KEY), String(listing)).toBe(false);
      expect(storage.map.get("other-app")).toBe("x");
    }
  });

  it("covers every key the app writes: each one starts with a Plunko prefix", () => {
    expect(PLUNKO_KEY_PREFIXES).toEqual(["kobby:", "kobby."]);
    expect(PLUNKO_KEYS).toEqual(["kobby:state:v1", "kobby:commitment:v1", "kobby.session.v1", "kobby.profile.v1", "kobby.lastSignIn.v1"]);
    for (const key of [STORAGE_KEY, COMMITMENT_STORAGE_KEY, SESSION_STORAGE_KEY, `${BACKUP_KEY_PREFIX}123`]) expect(isPlunkoKey(key), key).toBe(true);
    for (const key of ["other-lib:token", "kobbyish", "expo-secure", ""]) expect(isPlunkoKey(key), key).toBe(false);
    // Every place the app stores something uses one of those keys: no storage call names another.
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []));
    const writes: string[] = [];
    for (const file of [...walk("app"), ...walk("components"), ...walk("lib"), ...walk("shared"), ...walk("src"), ...walk("hooks")]) {
      for (const match of read(file).matchAll(/(?:AsyncStorage|SecureStore|localStorage|sessionStorage|storage)\.(?:setItem|setItemAsync)\(([^,]+),/g)) writes.push(`${file}: ${match[1].trim()}`);
    }
    expect(writes.length).toBeGreaterThanOrEqual(4);
    for (const write of writes) expect(write).toMatch(/: (STORAGE_KEY|`\$\{BACKUP_KEY_PREFIX\}\$\{Date\.now\(\)\}`|COMMITMENT_STORAGE_KEY|SESSION_STORAGE_KEY|PROFILE_TOKEN_KEY|LAST_METHOD_KEY|REMINDER_PREFS_KEY|PRICE_NEWS_CONFIG_KEY|PRICE_NEWS_STATE_KEY|key)$/);
    // The reminders' choice (on, asked, milestones sent) is a Plunko key, so Delete my data removes it.
    expect(isPlunkoKey(REMINDER_PREFS_KEY)).toBe(true);
    // Price news keeps what the background check needs and what it last said under Plunko keys too:
    // once they are gone the check finds no settings and stays silent.
    for (const key of [PRICE_NEWS_CONFIG_KEY, PRICE_NEWS_STATE_KEY]) expect(isPlunkoKey(key), key).toBe(true);
  });
});

describe("Delete my data: the store and the Me tab", () => {
  it("resets the store without writing a new record back", () => {
    const store = read("lib/state/kobby-store.tsx");
    const reset = store.slice(store.indexOf("const reset = useCallback"), store.indexOf("const value = useMemo"));
    // adopt, not commit: a wiped record is not stamped as a newer plan for the server.
    expect(reset).toMatch(/wiped\.current = true;\n(\s*\/\/.*\n)?\s*adopt\(\{ \.\.\.INITIAL_STATE, lastOpenDay: dayKey\(\) \}\);\n\s*AsyncStorage\.removeItem\(STORAGE_KEY\)/);
    expect(store).toMatch(/if \(wiped\.current\) \{\n\s*wiped\.current = false;\n\s*return;\n\s*\}\n\s*AsyncStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(state\)\)/);
  });

  it("the fresh state holds no receipt, moment, reading or goal", () => {
    expect(INITIAL_STATE).toMatchObject({ goal: null, goalName: null, target: null, receipts: [], moments: [], lastReading: null, depositMonths: [], firstDepositDay: null, completedLessons: [], onboarded: false });
  });

  it("asks first, then deletes everything, disconnects, and only then resets", () => {
    const me = read("app/(tabs)/me.tsx");
    expect(me).toMatch(/void deleteEverything\(\{\n\s*storage: AsyncStorage,\n\s*sessionStorage,\n\s*eraseServerProfile: profileSync\.erase,\n\s*signOut,\n\s*disconnect: wallet\.disconnect,\n\s*clearCache: \(\) => queryClient\.clear\(\),\n\s*cancelReminders: \(\) => notificationsApi\.cancel\(MONTHLY_REMINDER_ID\),\n\s*\}\)\.finally\(\(\) => \{\n\s*markDeleted\(\);\n\s*reset\(\);\n\s*router\.replace\("\/onboarding"\);/);
    expect(me.indexOf("setConfirmReset(true)")).toBeGreaterThan(-1);
    expect(me.indexOf("deleteEverything({")).toBeGreaterThan(me.indexOf("{ME.startOverConfirm}"));
    expect(ME_COPY.startOverConfirm).toMatch(/moves no money/);
  });

  it("says what it did, in these words, on the screen the user lands on", () => {
    expect(ME_COPY.deleted).toBe("Everything Plunko kept on this phone and your saved plan are deleted. Your money is in your own wallet and vaults; nothing there changed.");
    const onboarding = read("app/onboarding.tsx");
    expect(onboarding).toMatch(/const \[deleted\] = useState\(\(\) => wasJustDeleted\(\)\);/);
    expect(onboarding).toMatch(/\{copy\.me\.deleted\}/);
    clearDeleted();
    expect(wasJustDeleted()).toBe(false);
    markDeleted();
    expect(wasJustDeleted()).toBe(true);
    clearDeleted();
    expect(wasJustDeleted()).toBe(false);
  });

  it("lists what Plunko keeps above the delete button, and says plainly what the server keeps under the wallet", () => {
    const me = read("app/(tabs)/me.tsx");
    expect(me).toMatch(/<AdvancedDisclosure title=\{ME\.keepsTitle\}>/);
    expect(me.indexOf("{ME.keepsTitle}")).toBeLessThan(me.indexOf("{ME.startOver}"));
    expect(me.indexOf("{ME.keepsTitle}")).toBeLessThan(me.indexOf("{ME.startOverConfirm}"));
    expect(ME_COPY.keepsTitle).toBe("What Plunko keeps");
    const kept = ME_COPY.keepsPhone.join(" ");
    for (const piece of [/goal/, /lessons/, /receipt/i, /last reading/, /signed promise/, /wallet address/, /signed in/]) expect(kept).toMatch(piece);
    // Since 12 Dec 2026 the plan follows the wallet: the server copy is named, with how to erase it.
    expect(ME_COPY.keepsServer).toMatch(/^On Plunko's server, under your wallet address: your plan/);
    expect(ME_COPY.keepsServer).toMatch(/erase the saved plan/);
    expect(ME_COPY.keepsServer).toMatch(/never sold or shared/);
    expect(ME_COPY.keepsServer).toMatch(/Receipts and your signed promise stay on this phone/);
    expect(ME_COPY.keepsElsewhere).toMatch(/Deleting here does not touch it\./);
    for (const line of [...ME_COPY.keepsPhone, ME_COPY.keepsServer, ME_COPY.keepsElsewhere, ME_COPY.deleted, ME_COPY.startOverConfirm]) expect(line).not.toMatch(/!|\bsafe\b|guarantee/i);
  });
});
