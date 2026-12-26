import { describe, expect, test } from "bun:test"
import { openAuth, sealAuth } from "../src/machine/hpke"

const hex = (value: string) => new Uint8Array(Buffer.from(value, "hex"))

// RFC 9180, appendix A.1.3: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, Auth mode, sequence number 0.
const vector = {
  info: hex("4f6465206f6e2061204772656369616e2055726e"),
  once: hex("ff4442ef24fbc3c1ff86375b0be1e77e88a0de1e79b30896d73411c5ff4c3518"),
  enc: hex("23fb952571a14a25e3d678140cd0e5eb47a0961bb18afcf85896e5453c312e76"),
  recipient: hex("fdea67cf831f1ca98d8e27b1f6abeb5b7745e9d35348b80fa407ff6958f9137e"),
  recipientPublic: hex("1632d5c2f71c2b38d0a8fcc359355200caa8b1ffdf28618080466c909cb69b2e"),
  sender: hex("dc4a146313cce60a278a5323d321f051c5707e9c45ba21a3479fecdf76fc69dd"),
  senderPublic: hex("8b0c70873dc5aecb7f9ee4e62406a397b350e57012be45cf53b7105ae731790b"),
  plaintext: hex("4265617574792069732074727574682c20747275746820626561757479"),
  aad: hex("436f756e742d30"),
  ciphertext: hex("5fd92cc9d46dbf8943e72a07e42f363ed5f721212cd90bcfd072bfd9f44e06b80fd17824947496e21b680c141b"),
}

describe("HPKE Auth mode", () => {
  test("opens the RFC's message", () => {
    expect(openAuth(vector.recipient, vector.senderPublic, vector)).toEqual(vector.plaintext)
  })

  test("seals the RFC's message", () => {
    expect(sealAuth(vector.sender, vector.recipientPublic, vector.once, vector)).toEqual({ enc: vector.enc, ciphertext: vector.ciphertext })
  })

  test("opens nothing for another sender, info, aad or a changed byte", () => {
    const changed = vector.ciphertext.slice()
    changed[3] ^= 1
    expect(openAuth(vector.recipient, vector.recipientPublic, vector)).toBeUndefined()
    expect(openAuth(vector.recipient, vector.senderPublic, { ...vector, info: hex("00") })).toBeUndefined()
    expect(openAuth(vector.recipient, vector.senderPublic, { ...vector, aad: hex("00") })).toBeUndefined()
    expect(openAuth(vector.recipient, vector.senderPublic, { ...vector, ciphertext: changed })).toBeUndefined()
  })

  test("refuses a key of small order and a short message", () => {
    expect(openAuth(vector.recipient, vector.senderPublic, { ...vector, enc: new Uint8Array(32) })).toBeUndefined()
    expect(openAuth(vector.recipient, new Uint8Array(32), vector)).toBeUndefined()
    expect(openAuth(vector.recipient, vector.senderPublic, { ...vector, ciphertext: new Uint8Array(15) })).toBeUndefined()
  })
})
