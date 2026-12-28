// Watch Party transport: syncs playback between YahStream windows on the same
// device (second window, split screen, another browser profile) without a server.
// Uses BroadcastChannel when present and a localStorage ping as fallback.
const PREFIX = "yahstream.party.";

function makeCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export class WatchParty {
  /** @param {string} code @param {{host?:boolean, name?:string}} opts */
  constructor(code, opts = {}) {
    this.code = String(code || "").trim().toUpperCase();
    this.host = !!opts.host;
    this.name = String(opts.name || (this.host ? "Host" : "Guest"));
    this.peerId = Math.random().toString(36).slice(2, 10);
    this.channel = null;
    this.onState = null; // (state) => void   (guest receives the host state)
    this.onRequest = null; // (msg) => void  (host receives a guest request)
    this.onStatus = null; // (status) => void
    this.connected = false;
    this.remoteSeen = 0;
    this._storageKey = PREFIX + this.code;
    this._storageHandler = null;
    this._open();
  }

  _open() {
    try {
      if (typeof BroadcastChannel !== "undefined") {
        this.channel = new BroadcastChannel(PREFIX + this.code);
        this.channel.onmessage = (e) => this._receive(e.data);
      }
    } catch {
      this.channel = null;
    }
    try {
      this._storageHandler = (e) => {
        if (e.key !== this._storageKey || !e.newValue) return;
        try {
          this._receive(JSON.parse(e.newValue));
        } catch {}
      };
      window.addEventListener("storage", this._storageHandler);
    } catch {}
    if (this.host) {
      this.connected = true;
      this._emitStatus();
      this.announce();
    } else {
      this.send({ type: "hello", from: this.peerId, name: this.name });
      // No answer means no host window is open with this code.
      setTimeout(() => {
        if (!this.connected) this._emitStatus();
      }, 2600);
    }
  }

  _emitStatus(extra) {
    if (typeof this.onStatus === "function") {
      try {
        this.onStatus({ connected: this.connected, host: this.host, code: this.code, ...(extra || {}) });
      } catch {}
    }
  }

  /** Raw send to every window in the room. */
  send(msg) {
    const data = { ...msg, from: msg.from || this.peerId, ts: Date.now() };
    try {
      if (this.channel) this.channel.postMessage(data);
    } catch {}
    try {
      // The ping wakes storage listeners; the payload is removed right after.
      localStorage.setItem(this._storageKey, JSON.stringify(data));
      localStorage.removeItem(this._storageKey);
    } catch {}
  }

  _receive(msg) {
    if (!msg || typeof msg !== "object" || msg.from === this.peerId) return;
    if (msg.type === "hello") {
      if (this.host) {
        this.connected = true;
        this._emitStatus({ guests: 1 });
        if (this._lastState) this.send({ type: "state", state: this._lastState });
      } else {
        // Another guest: tell them who is hosting.
        this.send({ type: "host-here", to: msg.from });
      }
      return;
    }
    if (msg.type === "host-here" && msg.to === this.peerId && !this.host) {
      if (!this.connected) this._emitStatus({ hostFound: true });
      return;
    }
    if (msg.type === "state" && !this.host) {
      const first = !this.connected;
      this.connected = true;
      this.remoteSeen = Date.now();
      if (typeof this.onState === "function") this.onState(msg.state, first);
      if (first) this._emitStatus();
      return;
    }
    if (msg.type === "request" && this.host) {
      if (typeof this.onRequest === "function") this.onRequest(msg);
      if (this._lastState) this.send({ type: "state", state: this._lastState });
      return;
    }
    if (msg.type === "bye") {
      if (!this.host) {
        this.connected = false;
        this._emitStatus({ ended: true });
      }
    }
  }

  /** Host: broadcast the current playback state. */
  publish(state) {
    if (!this.host) return;
    this._lastState = state;
    this.send({ type: "state", state });
  }

  /** Guest: ask the host for the current state (or send a control wish). */
  request(kind, payload) {
    if (this.host) return;
    this.send({ type: "request", kind: kind || "sync", ...(payload || {}) });
  }

  announce() {
    this.send({ type: "hello" });
  }

  close() {
    try {
      this.send({ type: "bye" });
    } catch {}
    try {
      this.channel && this.channel.close();
    } catch {}
    if (this._storageHandler) {
      try {
        window.removeEventListener("storage", this._storageHandler);
      } catch {}
    }
    this.channel = null;
    this.connected = false;
  }
}

export { makeCode };
