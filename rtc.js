// Shared WebRTC helpers for pairing the clock (tablet) with a phone, without any server:
// the connection details travel as QR codes and the data goes straight over the local Wi-Fi / hotspot.
(() => {
  "use strict";

  const b64url = (bytes) => {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const unb64url = (str) => {
    const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };

  async function streamBytes(bytes, stream) {
    const out = new Blob([bytes]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(out).arrayBuffer());
  }

  /** Only the lines a peer needs, then deflate + base64url: small enough for one QR code. */
  async function pack(desc) {
    const keep = /^(v=|o=|s=|t=|a=group|a=msid-semantic|m=|c=|a=ice-|a=fingerprint|a=setup|a=mid|a=sctp|a=max-message|a=candidate)/;
    const sdp = desc.sdp
      .split(/\r?\n/)
      .filter((l) => keep.test(l))
      .join("\n");
    const raw = new TextEncoder().encode(`${desc.type === "offer" ? "o" : "a"}${sdp}`);
    return b64url(await streamBytes(raw, new CompressionStream("deflate-raw")));
  }

  async function unpack(code) {
    const text = new TextDecoder().decode(await streamBytes(unb64url(code.trim()), new DecompressionStream("deflate-raw")));
    return { type: text[0] === "o" ? "offer" : "answer", sdp: text.slice(1).split("\n").join("\r\n") + "\r\n" };
  }

  /** Wait until the local network addresses are collected (or give up after a few seconds). */
  function gathered(pc, ms = 4000) {
    if (pc.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      };
      const check = () => pc.iceGatheringState === "complete" && done();
      pc.addEventListener("icegatheringstatechange", check);
      setTimeout(done, ms);
    });
  }

  /** No STUN/TURN servers: devices meet on the same local network only, no internet involved. */
  const newPeer = () => new RTCPeerConnection({ iceServers: [] });

  function qrSvg(text, cell = 6) {
    const qr = qrcode(0, "L");
    qr.addData(text, "Byte");
    qr.make();
    return qr.createSvgTag({ cellSize: cell, margin: 3, scalable: true });
  }

  /** Read a QR code from the camera; resolves with its text. Uses the built-in detector when there is one. */
  async function scanQr(video, { prefix, signal } = {}) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    video.setAttribute("playsinline", "");
    await video.play();
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    signal?.addEventListener("abort", stop);
    const detector = "BarcodeDetector" in window ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    try {
      for (;;) {
        if (signal?.aborted) throw new DOMException("Przerwano", "AbortError");
        await new Promise((r) => setTimeout(r, 120));
        if (!video.videoWidth) continue;
        let text = null;
        if (detector) {
          try {
            text = (await detector.detect(video))[0]?.rawValue ?? null;
          } catch {
            /* fall back to jsQR below */
          }
        }
        if (!text) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          text = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
        }
        if (text && (!prefix || text.startsWith(prefix))) return text;
      }
    } finally {
      stop();
      video.srcObject = null;
    }
  }

  const supported = () =>
    "RTCPeerConnection" in window && "CompressionStream" in window && "DecompressionStream" in window;

  window.bnoRtc = { pack, unpack, gathered, newPeer, qrSvg, scanQr, supported };
})();
