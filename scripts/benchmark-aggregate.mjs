import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import candidate from "../worker.single.js";

const workers = [candidate];
if (process.argv[2]) workers.unshift((await import(pathToFileURL(process.argv[2]))).default);
const machines = Array.from({ length: 25 }, (_, index) => "hk-" + String(index).padStart(2, "0"));
const records = new Map([["meta:machine_order", JSON.stringify(machines)]]);
for (const machine of machines) {
  const links = Array.from({ length: 20 }, (_, offset) =>
    `trojan://example@${machine}.example:${443 + offset}?sni=tls.example#${machine}-${offset}`);
  records.set("report:" + machine, JSON.stringify({ content: Buffer.from(links.join("\n")).toString("base64") }));
}

let gets = 0;
let lists = 0;
const env = {
  READ_TOKEN: "benchmark-reader",
  SUBS: {
    async get(key, options) {
      gets++;
      const value = records.get(key);
      return value === undefined ? null : options?.type === "json" ? JSON.parse(value) : value;
    },
    async list() {
      lists++;
      return { keys: [...records.keys()].map((name) => ({ name })), list_complete: true };
    },
  },
};

const iterations = 50;
const rounds = 7;
const versions = await Promise.all(workers.map(async (worker) => {
  const health = await worker.fetch(new Request("https://local.example/health"), env);
  return (await health.json()).version;
}));
console.log(`${process.version}, in-memory KV, ${machines.length} machines, 500 nodes, ${rounds} rounds of ${iterations} requests, median ms/request`);
for (const format of ["links", "base64", "clash", "singbox"]) {
  const url = `https://local.example/sub/all/${env.READ_TOKEN}?format=${format}`;
  const samples = workers.map(() => []);
  let reference;
  for (let round = -1; round < rounds; round++) {
    const order = workers.map((_, index) => index);
    if (round % 2) order.reverse();
    for (const index of order) {
      gets = lists = 0;
      const start = performance.now();
      let payload;
      for (let iteration = 0; iteration < iterations; iteration++) {
        const response = await workers[index].fetch(new Request(url), env);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("x-nodes"), "500");
        payload = await response.text();
      }
      const elapsed = (performance.now() - start) / iterations;
      reference ??= payload;
      assert.equal(payload, reference);
      assert.equal(gets, iterations * 26);
      assert.equal(lists, iterations);
      if (round >= 0) samples[index].push(elapsed);
    }
  }
  const medians = samples.map((values) => values.sort((left, right) => left - right)[Math.floor(rounds / 2)]);
  console.log(format, Object.fromEntries(versions.map((version, index) => [version, Number(medians[index].toFixed(3))])), Buffer.byteLength(reference), "bytes");
}
