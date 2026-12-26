import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import Conf from "conf";

const fakeHome = vi.hoisted(() => ({ dir: "" }));

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  const homedir = () => fakeHome.dir;
  return { ...actual, homedir, default: { ...actual, homedir } };
});

describe("config that cannot be read", () => {
  const savedKey = process.env.SENDLY_CONFIG_KEY;
  let home: string;
  let dir: string;
  let file: string;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "sendly-cli-config-"));
    dir = path.join(home, ".sendly");
    file = path.join(dir, "config.json");
    fs.mkdirSync(dir, { recursive: true });
    fakeHome.dir = home;
    delete process.env.SENDLY_CONFIG_KEY;
    vi.resetModules();
  });

  afterEach(() => {
    if (savedKey === undefined) delete process.env.SENDLY_CONFIG_KEY;
    else process.env.SENDLY_CONFIG_KEY = savedKey;
    fs.rmSync(home, { recursive: true, force: true });
  });

  function asideCopies(): string[] {
    return fs.readdirSync(dir).filter((name) => name.startsWith("config.json.corrupt."));
  }

  it("moves a garbage file aside and starts from the defaults instead of throwing", async () => {
    fs.writeFileSync(file, "{not json at all");

    const config = await import("../../src/lib/config.js");

    expect(config.getConfig().baseUrl).toBe("https://sendly.live");
    expect(config.getConfigValue("environment")).toBe("test");
    const aside = asideCopies();
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, aside[0]), "utf8")).toBe("{not json at all");
  });

  it("moves aside a file encrypted with a key that no longer matches", async () => {
    const other = new Conf<{ apiKey?: string }>({
      projectName: "sendly",
      cwd: dir,
      configName: "config",
      encryptionKey: "a-key-from-another-machine",
    });
    other.set("apiKey", "sk_test_v1_elsewhere");
    const written = fs.readFileSync(file);
    process.env.SENDLY_CONFIG_KEY = "this-machines-key";

    const config = await import("../../src/lib/config.js");

    expect(config.getConfigValue("apiKey")).toBeUndefined();
    expect(config.getConfig().baseUrl).toBe("https://sendly.live");
    const aside = asideCopies();
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, aside[0])).equals(written)).toBe(true);
  });

  it("keeps a readable config where it is", async () => {
    process.env.SENDLY_CONFIG_KEY = "this-machines-key";
    const first = await import("../../src/lib/config.js");
    first.setConfig("baseUrl", "https://sendly.live");
    first.setApiKey("sk_test_v1_kept");
    vi.resetModules();

    const second = await import("../../src/lib/config.js");

    expect(second.getConfigValue("apiKey")).toBe("sk_test_v1_kept");
    expect(asideCopies()).toEqual([]);
  });
});
