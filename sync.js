// Tablet side of the phone pairing: shows a QR code for the phone, scans the phone's answer,
// then keeps the start list and the ticked-off runners in sync over a direct WebRTC data channel.
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const dlg = $("#pair");
  const qrBox = $("#pair-qr");
  const video = $("#pair-video");
  const status = $("#pair-status");
  const badge = $("#pilot-badge");
  let pc = null;
  let channel = null;
  let scanAbort = null;

  const setStatus = (text, kind = "") => {
    status.textContent = text;
    status.dataset.kind = kind;
  };
  const setBadge = (on) => {
    badge.hidden = !on;
  };

  function send() {
    if (channel?.readyState === "open") channel.send(JSON.stringify({ t: "state", ...window.bnoZegar.snapshot() }));
  }
  window.bnoZegar.onChange(send);
  // keep the phone's clock offset fresh
  setInterval(send, 30_000);

  function closePeer() {
    scanAbort?.abort();
    channel?.close();
    pc?.close();
    pc = channel = null;
    setBadge(false);
  }

  async function start() {
    if (!window.bnoRtc.supported()) {
      setStatus("Ta przeglądarka nie obsługuje połączenia z telefonem. Użyj Chrome albo Edge.", "error");
      return;
    }
    closePeer();
    $("#pair-step1").hidden = false;
    $("#pair-step2").hidden = true;
    qrBox.innerHTML = "";
    setStatus("Przygotowuję kod…");
    pc = window.bnoRtc.newPeer();
    channel = pc.createDataChannel("bno", { ordered: true });
    channel.onopen = () => {
      setStatus("Połączono z telefonem.", "ok");
      setBadge(true);
      send();
      setTimeout(() => dlg.open && dlg.close(), 900);
    };
    channel.onclose = () => setBadge(false);
    channel.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t === "done") window.bnoZegar.setDone(msg.id, !!msg.on);
        if (msg.t === "add") {
          const error = window.bnoZegar.addRow(msg.row);
          channel.send(JSON.stringify({ t: "addResult", ref: msg.ref, error }));
        }
        if (msg.t === "hello") send();
      } catch {
        /* ignore malformed messages */
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
        setBadge(false);
        if (dlg.open) setStatus("Nie udało się połączyć. Sprawdź, czy oba urządzenia są w tej samej sieci Wi-Fi, i spróbuj jeszcze raz.", "error");
      }
    };
    await pc.setLocalDescription(await pc.createOffer());
    await window.bnoRtc.gathered(pc);
    const code = await window.bnoRtc.pack(pc.localDescription);
    const url = new URL("pilot.html", location.href);
    url.hash = `o=${code}`;
    qrBox.innerHTML = window.bnoRtc.qrSvg(url.href);
    qrBox.dataset.url = url.href;
    setStatus("Zeskanuj ten kod aparatem telefonu.");
  }

  async function scanAnswer() {
    $("#pair-step1").hidden = true;
    $("#pair-step2").hidden = false;
    setStatus("Pokaż kamerze tabletu kod z ekranu telefonu…");
    scanAbort = new AbortController();
    try {
      const text = await window.bnoRtc.scanQr(video, { prefix: "BNOA:", signal: scanAbort.signal });
      setStatus("Łączę…");
      await pc.setRemoteDescription(await window.bnoRtc.unpack(text.slice(5)));
    } catch (err) {
      if (err.name === "AbortError") return;
      setStatus(
        err.name === "NotAllowedError" ? "Brak dostępu do kamery. Zezwól na kamerę w przeglądarce." : `Błąd: ${err.message}`,
        "error",
      );
    }
  }

  $("#btn-pair").addEventListener("click", () => {
    const settingsDialog = $("#settings");
    if (settingsDialog.open) settingsDialog.close();
    dlg.showModal();
    start();
  });
  $("#pair-next").addEventListener("click", scanAnswer);
  // same as scanning, for testing without a camera
  window.bnoSync = { accept: async (text) => pc.setRemoteDescription(await window.bnoRtc.unpack(text.replace(/^BNOA:/, ""))) };
  $("#pair-back").addEventListener("click", () => {
    scanAbort?.abort();
    $("#pair-step1").hidden = false;
    $("#pair-step2").hidden = true;
    setStatus("Zeskanuj ten kod aparatem telefonu.");
  });
  $("#pair-restart").addEventListener("click", start);
  $("#pair-close").addEventListener("click", () => {
    scanAbort?.abort();
    dlg.close();
  });
  badge.addEventListener("click", () => {
    dlg.showModal();
    setStatus("Telefon jest połączony. Możesz połączyć inny telefon (obecny zostanie rozłączony).", "ok");
  });
})();
