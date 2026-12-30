/* PaperX PDF encryption / decryption (Standard security handler).
   Protect: AES-256 (V5/R6). Unlock: RC4 40/128 (R2-R3), AES-128 (R4), AES-256 (R5/R6). */
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const PAD = new Uint8Array([0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A]);
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
const u8 = x => x instanceof Uint8Array ? x : new Uint8Array(x);

/* ---- MD5 ---- */
export function md5(data) {
  data = u8(data);
  const K = new Int32Array(64), S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const len = data.length, total = ((len + 8) >> 6) * 64 + 64, m = new Uint8Array(total);
  m.set(data); m[len] = 0x80;
  const bits = len * 8; for (let i = 0; i < 8; i++) m[total - 8 + i] = i < 4 ? (bits >>> (8 * i)) & 255 : Math.floor(bits / 2 ** (8 * i)) & 255;
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = m[off + i * 4] | (m[off + i * 4 + 1] << 8) | (m[off + i * 4 + 2] << 16) | (m[off + i * 4 + 3] << 24);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const t = D; D = C; C = B;
      const x = (A + F + K[i] + M[g]) | 0;
      B = (B + ((x << S[i]) | (x >>> (32 - S[i])))) | 0; A = t;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16);
  [a0, b0, c0, d0].forEach((v, i) => { for (let j = 0; j < 4; j++) out[i * 4 + j] = (v >>> (8 * j)) & 255; });
  return out;
}

/* ---- RC4 ---- */
export function rc4(key, data) {
  const s = new Uint8Array(256); for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; out[k] = data[k] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}

/* ---- AES (WebCrypto) ---- */
const aesKey = (k, use) => subtle.importKey("raw", k, { name: "AES-CBC" }, false, [use]);
async function aesEncrypt(key, iv, data) { return new Uint8Array(await subtle.encrypt({ name: "AES-CBC", iv }, await aesKey(key, "encrypt"), data)); }
async function aesDecrypt(key, iv, data) { return new Uint8Array(await subtle.decrypt({ name: "AES-CBC", iv }, await aesKey(key, "decrypt"), data)); }
/* CBC without padding (data length must be a multiple of 16) */
async function aesEncNoPad(key, iv, data) { return (await aesEncrypt(key, iv, data)).slice(0, data.length); }
async function aesDecNoPad(key, iv, data) {
  const last = data.slice(data.length - 16);
  const padBlock = (await aesEncrypt(key, last, new Uint8Array(16).fill(16))).slice(0, 16);
  return aesDecrypt(key, iv, cat(data, padBlock));
}
const sha = async (alg, d) => new Uint8Array(await subtle.digest(alg, d));

/* ---- R6 hash (Algorithm 2.B) ---- */
async function hashR6(pwd, salt, udata, rev) {
  let K = await sha("SHA-256", cat(pwd, salt, udata));
  if (rev < 6) return K;
  for (let i = 0; ; i++) {
    const one = cat(pwd, K, udata), K1 = new Uint8Array(one.length * 64);
    for (let r = 0; r < 64; r++) K1.set(one, r * one.length);
    const E = await aesEncNoPad(K.slice(0, 16), K.slice(16, 32), K1);
    let sum = 0; for (let j = 0; j < 16; j++) sum += E[j];
    K = await sha(["SHA-256", "SHA-384", "SHA-512"][sum % 3], E);
    if (i >= 63 && E[E.length - 1] <= i - 31) break;
  }
  return K.slice(0, 32);
}
const utf8pwd = p => enc.encode(p || "").slice(0, 127);
const padPwd = p => { const b = new Uint8Array(32); const s = enc.encode(p || "").slice(0, 32); b.set(s); b.set(PAD.slice(0, 32 - s.length), s.length); return b; };
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const le32 = v => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);

/* ---- helpers over pdf-lib objects ---- */
function strBytes(L, o) { return u8(o.asBytes()); }
function hexOf(b) { let s = ""; for (const x of b) s += x.toString(16).padStart(2, "0"); return s; }

async function walkStrings(L, obj, fn) {
  if (obj instanceof L.PDFString || obj instanceof L.PDFHexString) return fn(obj);
  if (obj instanceof L.PDFDict) {
    for (const [k, v] of obj.entries()) { const r = await walkStrings(L, v, fn); if (r) obj.set(k, r); }
  } else if (obj instanceof L.PDFArray) {
    for (let i = 0; i < obj.size(); i++) { const r = await walkStrings(L, obj.get(i), fn); if (r) obj.set(i, r); }
  }
  return null;
}

/* Apply fn(bytes, ref) -> bytes to every stream and string except the Encrypt dict, XRef streams and objects inside object streams. */
async function transformAll(L, context, fn, skip = new Set()) {
  const encRef = context.trailerInfo.Encrypt;
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (ref === encRef || skip.has(ref.tag)) continue;
    const isStream = obj instanceof L.PDFRawStream;
    const dict = isStream ? obj.dict : obj;
    if (isStream) {
      const type = obj.dict.lookup(L.PDFName.of("Type"));
      if (type === L.PDFName.of("XRef")) continue;
      const out = await fn(u8(obj.contents), ref);
      obj.contents = out; obj.dict.set(L.PDFName.of("Length"), L.PDFNumber.of(out.length));
    }
    await walkStrings(L, dict, async s => L.PDFHexString.of(hexOf(await fn(strBytes(L, s), ref))));
    if (!isStream && (obj instanceof L.PDFString || obj instanceof L.PDFHexString)) context.assign(ref, L.PDFHexString.of(hexOf(await fn(strBytes(L, obj), ref))));
  }
}

/* ================= Protect ================= */
/* perms: {print, copy, modify, annotate} booleans */
export async function encryptPdf(L, bytes, { userPassword, ownerPassword, perms = {} }) {
  if (!userPassword) throw new Error("Enter a password.");
  // Normalise: load, save without object streams, reload so every stream is a raw stream.
  let doc = await L.PDFDocument.load(bytes);
  const flat = await doc.save({ useObjectStreams: false });
  doc = await L.PDFDocument.load(flat, { updateMetadata: false });
  const ctx = doc.context;

  let P = 0xFFFFF0C0 | 0;                       // all permissions off, reserved bits set
  if (perms.print) P |= 4 | 2048;
  if (perms.modify) P |= 8 | 1024;
  if (perms.copy) P |= 16 | 512;
  if (perms.annotate) P |= 32 | 256;

  const fileKey = rand(32), up = utf8pwd(userPassword), op = utf8pwd(ownerPassword || hexOf(rand(16)));
  const uVS = rand(8), uKS = rand(8);
  const U = cat(await hashR6(up, uVS, new Uint8Array(0), 6), uVS, uKS);
  const UE = await aesEncNoPad(await hashR6(up, uKS, new Uint8Array(0), 6), new Uint8Array(16), fileKey);
  const oVS = rand(8), oKS = rand(8);
  const O = cat(await hashR6(op, oVS, U, 6), oVS, oKS);
  const OE = await aesEncNoPad(await hashR6(op, oKS, U, 6), new Uint8Array(16), fileKey);
  const permsBlock = cat(le32(P), new Uint8Array([255, 255, 255, 255]), enc.encode("Tadb"), rand(4));
  const Perms = await aesEncNoPad(fileKey, new Uint8Array(16), permsBlock);

  await transformAll(L, ctx, async data => { const iv = rand(16); return cat(iv, await aesEncrypt(fileKey, iv, data)); });

  const N = n => L.PDFName.of(n), H = b => L.PDFHexString.of(hexOf(b));
  const stdCF = ctx.obj({ AuthEvent: N("DocOpen"), CFM: N("AESV3"), Length: 32 });
  const encDict = ctx.obj({
    Filter: N("Standard"), V: 5, R: 6, Length: 256, CF: ctx.obj({ StdCF: stdCF }), StmF: N("StdCF"), StrF: N("StdCF"),
    O: H(O), U: H(U), OE: H(OE), UE: H(UE), Perms: H(Perms), P, EncryptMetadata: true
  });
  ctx.trailerInfo.Encrypt = ctx.register(encDict);
  const id = H(rand(16)); ctx.trailerInfo.ID = ctx.obj([id, id]);
  return doc.save({ useObjectStreams: false });
}

/* ================= Unlock ================= */
export async function decryptPdf(L, bytes, password) {
  bytes = u8(bytes);
  const P = L.PDFParser.prototype, OSP = L.PDFObjectStreamParser, C = L.PDFContext.prototype;
  const origHeader = P.parseIndirectObjectHeader, origFor = OSP.forStream, origAssign = C.assign;
  let currentRef = null, keyFn = null, collecting = false;
  const inObjStm = new Set();
  P.parseIndirectObjectHeader = function () { const r = origHeader.apply(this, arguments); currentRef = r; return r; };
  C.assign = function (ref) { if (collecting) inObjStm.add(ref.tag); return origAssign.apply(this, arguments); };
  OSP.forStream = function (stream, tick) {
    const ref = currentRef;
    return {
      parseIntoContext: async () => {
        if (!keyFn) return;                                  // pass 1: skip object streams
        stream.contents = await keyFn(u8(stream.contents), ref);
        collecting = true;
        try { await origFor.call(OSP, stream, tick).parseIntoContext(); } finally { collecting = false; }
      }
    };
  };
  try {
    // Pass 1: read the Encrypt dictionary (never stored inside an object stream).
    const ctx1 = await L.PDFParser.forBytesWithOptions(bytes, Infinity, false).parseDocument();
    const E = ctx1.lookup(ctx1.trailerInfo.Encrypt);
    if (!(E instanceof L.PDFDict)) throw new Error("This PDF isn't password-protected.");
    keyFn = await makeDecryptor(L, ctx1, E, password || "");
    // Pass 2: full parse, decrypting object streams as they are read.
    const doc = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const ctx = doc.context, encRef = ctx.trailerInfo.Encrypt;
    await transformAll(L, ctx, (data, ref) => keyFn(data, ref), inObjStm);
    delete ctx.trailerInfo.Encrypt; ctx.delete(encRef);
    return await doc.save({ useObjectStreams: false });
  } finally {
    P.parseIndirectObjectHeader = origHeader; OSP.forStream = origFor; C.assign = origAssign;
  }
}

async function makeDecryptor(L, ctx, E, password) {
  const num = k => { const v = E.lookup(L.PDFName.of(k)); return v ? v.asNumber() : 0; };
  const bytesOf = k => { const v = E.lookup(L.PDFName.of(k)); return v ? u8(v.asBytes()) : new Uint8Array(0); };
  const V = num("V"), R = num("R"), Pv = num("P") | 0;
  const O = bytesOf("O"), U = bytesOf("U");
  const filter = E.lookup(L.PDFName.of("Filter"));
  if (filter !== L.PDFName.of("Standard")) throw new Error("This PDF uses a security type PaperX can't unlock (certificate or DRM).");
  let cfm = V === 1 || V === 2 ? "V2" : null;
  if (V >= 4) {
    const cf = E.lookup(L.PDFName.of("CF")), stmf = E.lookup(L.PDFName.of("StmF"));
    const f = cf && stmf && cf.lookup(stmf); const m = f && f.lookup(L.PDFName.of("CFM"));
    cfm = m ? m.asString().replace("/", "") : "None";
  }
  const pwd = enc.encode(password);
  let key;
  if (R >= 5) {
    const OE = bytesOf("OE"), UE = bytesOf("UE"), up = pwd.slice(0, 127);
    if (eq(await hashR6(up, O.slice(32, 40), U.slice(0, 48), R), O.slice(0, 32))) {
      key = await aesDecNoPad(await hashR6(up, O.slice(40, 48), U.slice(0, 48), R), new Uint8Array(16), OE);
    } else if (eq(await hashR6(up, U.slice(32, 40), new Uint8Array(0), R), U.slice(0, 32))) {
      key = await aesDecNoPad(await hashR6(up, U.slice(40, 48), new Uint8Array(0), R), new Uint8Array(16), UE);
    } else throw new Error("Wrong password.");
  } else {
    const idArr = ctx.trailerInfo.ID ? ctx.lookup(ctx.trailerInfo.ID) : null;
    const id0 = idArr && idArr.size && idArr.size() ? u8(idArr.lookup(0).asBytes()) : new Uint8Array(0);
    const n = R === 2 ? 5 : (num("Length") || 40) / 8;
    const encMeta = E.lookup(L.PDFName.of("EncryptMetadata"));
    const userKey = padded => {
      let h = md5(cat(padded, O, le32(Pv), id0, R >= 4 && encMeta && encMeta.asBoolean && !encMeta.asBoolean() ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)));
      if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h.slice(0, n));
      return h.slice(0, n);
    };
    const checkUser = k => {
      if (R === 2) return eq(rc4(k, PAD), U);
      let x = rc4(k, md5(cat(PAD, id0)));
      for (let i = 1; i <= 19; i++) x = rc4(k.map(b => b ^ i), x);
      return eq(x, U.slice(0, 16));
    };
    let k = userKey(padPwd(password));
    if (!checkUser(k)) {
      // Try as owner password: recover the user password from O.
      let h = md5(padPwd(password)); if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
      const ok = h.slice(0, n); let up = O;
      if (R === 2) up = rc4(ok, O); else for (let i = 19; i >= 0; i--) up = rc4(ok.map(b => b ^ i), up);
      k = userKey(up);
      if (!checkUser(k)) throw new Error("Wrong password.");
    }
    key = k;
  }
  const aes = cfm === "AESV2" || cfm === "AESV3";
  return async (data, ref) => {
    if (cfm === "None" || cfm === "Identity") return data;
    let k = key;
    if (R < 5) {
      const n = ref.objectNumber, g = ref.generationNumber;
      k = md5(cat(key, new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255]), aes ? enc.encode("sAlT") : new Uint8Array(0))).slice(0, Math.min(key.length + 5, 16));
    }
    if (!aes) return rc4(k, data);
    if (data.length < 32 || data.length % 16) return data.length <= 16 ? new Uint8Array(0) : data;
    try { return await aesDecrypt(k, data.slice(0, 16), data.slice(16)); } catch { return new Uint8Array(0); }
  };
}
