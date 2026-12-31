var __defProp = Object.defineProperty;
var __typeError = (msg) => {
  throw TypeError(msg);
};
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);
var __privateMethod = (obj, member, method) => (__accessCheck(obj, member, "access private method"), method);
var __privateWrapper = (obj, member, setter, getter) => ({
  set _(value) {
    __privateSet(obj, member, value, setter);
  },
  get _() {
    return __privateGet(obj, member, getter);
  }
});
var _a2, _e2, _t2, _n2, _r2, _i2, _a3, _o2, _s, _c, _l, _u, _d, _f2, _p, _m, _e_instances, h_fn, g_fn, __fn, v_fn, y_fn, b_fn, x_fn, _b, _c2, _e3, _t3, _n3, _r3, _i3, _a4, _o3, _s2, _c3, _l2, _u2, _d2, _f3, _p2, _m2, _h, _Bi_instances, g_fn2, __fn2, v_fn2, y_fn2, b_fn2, x_fn2, S_fn, C_fn, w_fn, _d3, _e4, _t4, _n4, _r4, _i4, _a5, _o4, _e5, _e6, _t5, _n5, _f, _e_instances2, r_fn, _e7, _t6, _g;
var e = Object.create, t = Object.defineProperty, n = Object.getOwnPropertyDescriptor, r = Object.getOwnPropertyNames, i = Object.getPrototypeOf, a = Object.prototype.hasOwnProperty, o = (e2, t2, n2) => () => {
  if (n2) throw n2[0];
  try {
    return e2 && (t2 = e2(e2 = 0)), t2;
  } catch (e3) {
    throw n2 = [e3], e3;
  }
}, s = (e2, t2) => () => (t2 || (e2((t2 = { exports: {} }).exports, t2), e2 = null), t2.exports), c = (e2, n2) => {
  let r2 = {};
  for (var i2 in e2) t(r2, i2, { get: e2[i2], enumerable: true });
  return n2 || t(r2, Symbol.toStringTag, { value: `Module` }), r2;
}, l = (e2, i2, o2, s2) => {
  if (i2 && typeof i2 == `object` || typeof i2 == `function`) for (var c2 = r(i2), l2 = 0, u2 = c2.length, d2; l2 < u2; l2++) d2 = c2[l2], !a.call(e2, d2) && d2 !== o2 && t(e2, d2, { get: ((e3) => i2[e3]).bind(null, d2), enumerable: !(s2 = n(i2, d2)) || s2.enumerable });
  return e2;
}, u = (n2, r2, o2) => (o2 = n2 == null ? {} : e(i(n2)), l(r2 || !n2 || !n2.__esModule || !a.call(n2, `default`) ? t(o2, `default`, { value: n2, enumerable: true }) : o2, n2)), d = (e2) => a.call(e2, `module.exports`) ? e2[`module.exports`] : l(t({}, `__esModule`, { value: true }), e2), f = ((e2) => typeof require < `u` ? require : typeof Proxy < `u` ? new Proxy(e2, { get: (e3, t2) => (typeof require < `u` ? require : e3)[t2] }) : e2)(function(e2) {
  if (typeof require < `u`) return require.apply(this, arguments);
  throw Error('Calling `require` for "' + e2 + "\" in an environment that doesn't expose the `require` function. See https://rolldown.rs/in-depth/bundling-cjs#require-external-modules for more details.");
}), p = Array.isArray, m = Array.prototype.indexOf, h = Array.prototype.includes, g = Array.from, _ = Object.defineProperty, v = Object.getOwnPropertyDescriptor, y = Object.getOwnPropertyDescriptors, b = Object.prototype, x = Array.prototype, S = Object.getPrototypeOf, ee = Object.isExtensible;
function te(e2) {
  return typeof e2 == `function`;
}
var C = () => {
};
function ne(e2) {
  return typeof (e2 == null ? void 0 : e2.then) == `function`;
}
function re(e2) {
  for (var t2 = 0; t2 < e2.length; t2++) e2[t2]();
}
function ie() {
  var e2, t2;
  return { promise: new Promise((n2, r2) => {
    e2 = n2, t2 = r2;
  }), resolve: e2, reject: t2 };
}
function ae(e2, t2, n2 = false) {
  return e2 === void 0 ? n2 ? t2() : t2 : e2;
}
function oe(e2, t2) {
  if (Array.isArray(e2)) return e2;
  if (t2 === void 0 || !(Symbol.iterator in e2)) return Array.from(e2);
  let n2 = [];
  for (let r2 of e2) if (n2.push(r2), n2.length === t2) break;
  return n2;
}
var se = 1 << 24, w = 1024, T = 2048, ce = 4096, le = 8192, ue = 16384, de = 32768, fe = 1 << 25, pe = 65536, me = 1 << 18, he = 1 << 19, ge = 1 << 20, _e = 1 << 25, ve = 65536, ye = 1 << 21, be = 1 << 22, xe = 1 << 23, Se = Symbol(`$state`), Ce = Symbol(`component`), we = Symbol(`legacy props`), Te = Symbol(``), Ee = Symbol(`proxy path`), De = Symbol(`attributes`), Oe = Symbol(`class`), ke = Symbol(`style`), Ae = Symbol(`text`), je = Symbol(`form reset`), Me = new class extends Error {
  name = `StaleReactionError`;
  message = "The reaction that called `getAbortSignal()` was re-run or destroyed";
}(), Ne = !!((_a2 = globalThis.document) == null ? void 0 : _a2.contentType) && globalThis.document.contentType.includes(`xml`), Pe = {}, E = Symbol(`uninitialized`), Fe = `http://www.w3.org/1999/xhtml`, Ie = `http://www.w3.org/2000/svg`, Le = `http://www.w3.org/1998/Math/MathML`;
function Re() {
  console.warn(`https://svelte.dev/e/derived_inert`);
}
function ze(e2) {
  console.warn(`https://svelte.dev/e/hydratable_missing_but_expected`);
}
function Be(e2) {
  console.warn(`https://svelte.dev/e/hydration_mismatch`);
}
function Ve() {
  console.warn(`https://svelte.dev/e/select_multiple_invalid_value`);
}
function He() {
  console.warn(`https://svelte.dev/e/svelte_boundary_reset_noop`);
}
var D = false;
function O(e2) {
  D = e2;
}
var k;
function A(e2) {
  if (e2 === null) throw Be(), Pe;
  return k = e2;
}
function j() {
  return A(B(k));
}
function Ue(e2) {
  if (D) {
    if (B(k) !== null) throw Be(), Pe;
    k = e2;
  }
}
function We(e2 = 1) {
  if (D) {
    for (var t2 = e2, n2 = k; t2--; ) n2 = B(n2);
    k = n2;
  }
}
function Ge(e2 = true) {
  for (var t2 = 0, n2 = k; ; ) {
    if (n2.nodeType === 8) {
      var r2 = n2.data;
      if (r2 === `]`) {
        if (t2 === 0) return n2;
        --t2;
      } else (r2 === `[` || r2 === `[!` || r2[0] === `[` && !isNaN(Number(r2.slice(1)))) && (t2 += 1);
    }
    var i2 = B(n2);
    e2 && n2.remove(), n2 = i2;
  }
}
function Ke(e2) {
  if (!e2 || e2.nodeType !== 8) throw Be(), Pe;
  return e2.data;
}
function qe(e2) {
  return e2 === this.v;
}
function Je(e2, t2) {
  return e2 == e2 ? e2 !== t2 || typeof e2 == `object` && !!e2 || typeof e2 == `function` : t2 == t2;
}
function Ye(e2) {
  return !Je(e2, this.v);
}
function Xe(e2) {
  throw Error(`https://svelte.dev/e/experimental_async_required`);
}
function Ze(e2) {
  throw Error(`https://svelte.dev/e/lifecycle_outside_component`);
}
function Qe() {
  throw Error(`https://svelte.dev/e/missing_context`);
}
function $e() {
  throw Error(`https://svelte.dev/e/async_derived_orphan`);
}
function et(e2, t2, n2) {
  throw Error(`https://svelte.dev/e/each_key_duplicate`);
}
function tt(e2) {
  throw Error(`https://svelte.dev/e/effect_in_teardown`);
}
function nt() {
  throw Error(`https://svelte.dev/e/effect_in_unowned_derived`);
}
function rt(e2) {
  throw Error(`https://svelte.dev/e/effect_orphan`);
}
function it() {
  throw Error(`https://svelte.dev/e/effect_update_depth_exceeded`);
}
function at() {
  throw Error(`https://svelte.dev/e/fork_discarded`);
}
function ot() {
  throw Error(`https://svelte.dev/e/fork_timing`);
}
function st() {
  throw Error(`https://svelte.dev/e/get_abort_signal_outside_reaction`);
}
function ct() {
  throw Error(`https://svelte.dev/e/hydration_failed`);
}
function lt(e2) {
  throw Error(`https://svelte.dev/e/lifecycle_legacy_only`);
}
function ut(e2) {
  throw Error(`https://svelte.dev/e/props_invalid_value`);
}
function dt() {
  throw Error(`https://svelte.dev/e/state_descriptors_fixed`);
}
function ft() {
  throw Error(`https://svelte.dev/e/state_prototype_fixed`);
}
function pt() {
  throw Error(`https://svelte.dev/e/state_unsafe_mutation`);
}
function mt() {
  throw Error(`https://svelte.dev/e/svelte_boundary_reset_onerror`);
}
var ht = [];
function gt(e2, t2 = false, n2 = false) {
  return _t(e2, /* @__PURE__ */ new Map(), ``, ht, null, n2);
}
function _t(e2, t2, n2, r2, i2 = null, a2 = false) {
  if (typeof e2 == `object` && e2) {
    var o2 = t2.get(e2);
    if (o2 !== void 0) return o2;
    if (e2 instanceof Map) return new Map(e2);
    if (e2 instanceof Set) return new Set(e2);
    if (p(e2)) {
      var s2 = Array(e2.length);
      t2.set(e2, s2), i2 !== null && t2.set(i2, s2);
      for (var c2 = 0; c2 < e2.length; c2 += 1) {
        var l2 = e2[c2];
        c2 in e2 && (s2[c2] = _t(l2, t2, n2, r2, null, a2));
      }
      return s2;
    }
    if (S(e2) === b) {
      s2 = {}, t2.set(e2, s2), i2 !== null && t2.set(i2, s2);
      for (var u2 of Object.keys(e2)) s2[u2] = _t(e2[u2], t2, n2, r2, null, a2);
      return s2;
    }
    if (e2 instanceof Date) return e2.getTime(), structuredClone(e2);
    if (typeof e2.toJSON == `function` && !a2) return _t(e2.toJSON(), t2, n2, r2, e2);
  }
  if (e2 instanceof EventTarget) return e2;
  try {
    return structuredClone(e2);
  } catch {
    return e2;
  }
}
function vt(e2, t2) {
  return e2.label = t2, yt(e2.v, t2), e2;
}
function yt(e2, t2) {
  var _a6;
  return (_a6 = e2 == null ? void 0 : e2[Ee]) == null ? void 0 : _a6.call(e2, t2), e2;
}
function bt(e2) {
  return typeof e2 == `symbol` ? `Symbol(${e2.description})` : typeof e2 == `function` ? `<function>` : typeof e2 == `object` && e2 ? `<object>` : String(e2);
}
function xt(e2, t2, n2) {
  let r2 = {};
  return [() => (n2(r2) || Qe(), e2(r2)), (e3) => t2(r2, e3), () => n2(r2)];
}
function St(e2) {
  var _a6;
  let t2 = e2.p;
  for (; t2 !== null && t2.c === null; ) t2 = t2.p;
  return (_a6 = t2 == null ? void 0 : t2.c) != null ? _a6 : null;
}
function Ct(e2, t2) {
  var _a6;
  return e2 === null && Ze(t2), (_a6 = e2.c) != null ? _a6 : e2.c = new Map(St(e2) || void 0);
}
var M = null;
function wt(e2) {
  M = e2;
}
function Tt() {
  return xt(Et, Dt, Ot);
}
function Et(e2) {
  return Ct(M, `getContext`).get(e2);
}
function Dt(e2, t2) {
  return Ct(M, `setContext`).set(e2, t2), t2;
}
function Ot(e2) {
  return Ct(M, `hasContext`).has(e2);
}
function kt() {
  return Ct(M, `getAllContexts`);
}
function At(e2, t2 = false, n2) {
  M = { p: M, i: false, c: null, e: null, s: e2, x: null, r: q, l: null };
}
function jt(e2) {
  var t2 = M, n2 = t2.e;
  if (n2 !== null) {
    t2.e = null;
    for (var r2 of n2) fr(r2);
  }
  return e2 !== void 0 && (t2.x = e2), t2.i = true, M = t2.p, Mt(e2);
}
function Mt(e2 = {}) {
  return _(e2, Ce, { value: true }), e2;
}
function Nt() {
  return true;
}
var Pt = [];
function Ft() {
  var e2 = Pt;
  Pt = [], re(e2);
}
function N(e2) {
  if (Pt.length === 0 && !mn) {
    var t2 = Pt;
    queueMicrotask(() => {
      t2 === Pt && Ft();
    });
  }
  Pt.push(e2);
}
function It() {
  for (; Pt.length > 0; ) Ft();
}
var Lt = ~(T | ce | w);
function P(e2, t2) {
  e2.f = e2.f & Lt | t2;
}
function Rt(e2) {
  e2.f & 512 || e2.deps === null ? P(e2, w) : P(e2, ce);
}
function zt(e2) {
  if (e2 !== null) for (let t2 of e2) t2.f & 2 && t2.f & 65536 && (t2.f ^= ve, zt(t2.deps));
}
function Bt(e2, t2, n2) {
  e2.f & 2048 ? t2.add(e2) : e2.f & 4096 && n2.add(e2), zt(e2.deps), P(e2, w);
}
var Vt = [];
function Ht(e2, t2 = C) {
  let n2 = null, r2 = /* @__PURE__ */ new Set();
  function i2(t3) {
    if (Je(e2, t3) && (e2 = t3, n2)) {
      let t4 = !Vt.length;
      for (let t5 of r2) t5[1](), Vt.push(t5, e2);
      if (t4) {
        for (let e3 = 0; e3 < Vt.length; e3 += 2) Vt[e3][0](Vt[e3 + 1]);
        Vt.length = 0;
      }
    }
  }
  function a2(t3) {
    i2(t3(e2));
  }
  function o2(o3, s2 = C) {
    let c2 = [o3, s2];
    return r2.add(c2), r2.size === 1 && (n2 = t2(i2, a2) || C), o3(e2), () => {
      r2.delete(c2), r2.size === 0 && n2 && (n2(), n2 = null);
    };
  }
  return { set: i2, update: a2, subscribe: o2 };
}
var Ut = false;
function Wt(e2) {
  var t2 = Ut;
  try {
    return Ut = false, [e2(), Ut];
  } finally {
    Ut = t2;
  }
}
function Gt(e2, t2) {
  if (t2) {
    let t3 = document.body;
    e2.autofocus = true, N(() => {
      document.activeElement === t3 && e2.focus();
    });
  }
}
var Kt = false;
function qt() {
  Kt || (Kt = true, document.addEventListener(`reset`, (e2) => {
    Promise.resolve().then(() => {
      var _a6;
      if (!e2.defaultPrevented) for (let t2 of e2.target.elements) (_a6 = t2[je]) == null ? void 0 : _a6.call(t2);
    });
  }, { capture: true }));
}
function Jt(e2) {
  var t2 = W, n2 = q;
  K(null), Lr(null);
  try {
    return e2();
  } finally {
    K(t2), Lr(n2);
  }
}
function Yt(e2, t2, n2, r2 = n2) {
  e2.addEventListener(t2, () => Jt(n2));
  let i2 = e2[je];
  e2[je] = i2 ? () => {
    i2(), r2(true);
  } : () => r2(true), qt();
}
function Xt(e2, t2, n2, r2) {
  let i2 = Nt() ? en : an;
  var a2 = e2.filter((e3) => !e3.settled), o2 = t2.map(i2);
  if (n2.length === 0 && a2.length === 0) {
    r2(o2);
    return;
  }
  var s2 = q, c2 = Zt(), l2 = a2.length === 1 ? a2[0].promise : a2.length > 1 ? Promise.all(a2.map((e3) => e3.promise)) : null;
  function u2(e3) {
    if (!(s2.f & 16384)) {
      c2();
      try {
        r2([...o2, ...e3]);
      } catch (e4) {
        or(e4, s2);
      }
      Qt();
    }
  }
  var d2 = $t();
  if (n2.length === 0) {
    l2.then(() => u2([])).finally(d2);
    return;
  }
  function f2() {
    Promise.all(n2.map((e3) => nn(e3))).then(u2).catch((e3) => or(e3, s2)).finally(d2);
  }
  l2 ? l2.then(() => {
    c2(), f2(), Qt();
  }) : f2();
}
function Zt() {
  var e2 = q, t2 = W, n2 = M, r2 = F;
  return function(i2 = true) {
    Lr(e2), K(t2), wt(n2), i2 && !(e2.f & 16384) && (r2 == null ? void 0 : r2.activate(), r2 == null ? void 0 : r2.apply());
  };
}
function Qt(e2 = true) {
  Lr(null), K(null), wt(null), e2 && (F == null ? void 0 : F.deactivate());
}
function $t() {
  var e2 = q, t2 = e2.b, n2 = F, r2 = !!(t2 == null ? void 0 : t2.is_rendered());
  return t2 == null ? void 0 : t2.update_pending_count(1, n2), n2.increment(r2, e2), () => {
    t2 == null ? void 0 : t2.update_pending_count(-1, n2), n2.decrement(r2, e2);
  };
}
function en(e2) {
  var t2 = 2 | T;
  return q !== null && (q.f |= he), { ctx: M, deps: null, effects: null, equals: qe, f: t2, fn: e2, reactions: null, rv: 0, v: E, wv: 0, parent: q, ac: null };
}
var tn = Symbol(`obsolete`);
function nn(e2, t2, n2) {
  let r2 = q;
  r2 === null && $e();
  var i2 = void 0, a2 = Pn(E), o2 = !W, s2 = /* @__PURE__ */ new Set();
  return _r(() => {
    var _a6, _b2;
    var t3 = q, n3 = ie();
    i2 = n3.promise;
    try {
      Promise.resolve(e2()).then(n3.resolve, (e3) => {
        e3 !== Me && n3.reject(e3);
      }).finally(Qt);
    } catch (e3) {
      n3.reject(e3), Qt();
    }
    var c2 = F;
    if (o2) {
      if (t3.f & 32768) var l2 = $t();
      if ((_a6 = r2.b) == null ? void 0 : _a6.is_rendered()) (_b2 = c2.async_deriveds.get(t3)) == null ? void 0 : _b2.reject(tn);
      else for (let e3 of s2.values()) e3.reject(tn);
      s2.add(n3), c2.async_deriveds.set(t3, n3);
    }
    let u2 = (e3, t4 = void 0) => {
      l2 == null ? void 0 : l2(), s2.delete(n3), t4 !== tn && (c2.activate(), t4 ? (a2.f |= xe, Ln(a2, t4)) : (a2.f & 8388608 && (a2.f ^= xe), Ln(a2, e3)), c2.deactivate());
    };
    n3.promise.then(u2, (e3) => u2(null, e3 || `unknown`));
  }), ur(() => {
    for (let e3 of s2) e3.reject(tn);
  }), new Promise((e3) => {
    function t3(n3) {
      function r3() {
        n3 === i2 ? e3(a2) : t3(i2);
      }
      n3.then(r3, r3);
    }
    t3(i2);
  });
}
function rn(e2) {
  let t2 = en(e2);
  return zr(t2), t2;
}
function an(e2) {
  let t2 = en(e2);
  return t2.equals = Ye, t2;
}
function on(e2) {
  var t2 = e2.effects;
  if (t2 !== null) {
    e2.effects = null;
    for (var n2 = 0; n2 < t2.length; n2 += 1) U(t2[n2]);
  }
}
function sn(e2) {
  var t2, n2 = q, r2 = e2.parent;
  if (!Fr && r2 !== null && e2.v !== E && r2.f & 24576) return Re(), e2.v;
  Lr(r2);
  try {
    e2.f &= ~ve, on(e2), t2 = Jr(e2);
  } finally {
    Lr(n2);
  }
  return t2;
}
function cn(e2) {
  var t2 = sn(e2);
  if (!e2.equals(t2) && (e2.wv = Gr(), (!(F == null ? void 0 : F.is_fork) || e2.deps === null) && (F === null ? e2.v = t2 : (F.capture(e2, t2, true), fn == null ? void 0 : fn.capture(e2, t2, true)), e2.deps === null))) {
    P(e2, w);
    return;
  }
  Fr || (I === null ? Rt(e2) : (lr() || (F == null ? void 0 : F.is_fork)) && I.set(e2, t2));
}
function ln(e2) {
  var _a6;
  if (e2.effects !== null) for (let t2 of e2.effects) (t2.teardown || t2.ac) && ((_a6 = t2.teardown) == null ? void 0 : _a6.call(t2), t2.ac !== null && Jt(() => {
    t2.ac.abort(Me), t2.ac = null;
  }), t2.fn !== null && (t2.teardown = C), Zr(t2, 0), wr(t2));
}
function un(e2) {
  if (e2.effects !== null) for (let t2 of e2.effects) t2.teardown && t2.fn !== null && Qr(t2);
}
var dn = null, F = null, fn = null, I = null, pn = null, mn = false, hn = false, gn = null, _n = null, vn = 0, yn = 1, bn = (_b = class {
  constructor() {
    __privateAdd(this, _e_instances);
    __publicField(this, "id", yn++);
    __privateAdd(this, _e2, false);
    __publicField(this, "linked", true);
    __privateAdd(this, _t2, null);
    __privateAdd(this, _n2, null);
    __publicField(this, "async_deriveds", /* @__PURE__ */ new Map());
    __publicField(this, "current", /* @__PURE__ */ new Map());
    __publicField(this, "previous", /* @__PURE__ */ new Map());
    __privateAdd(this, _r2, /* @__PURE__ */ new Set());
    __privateAdd(this, _i2, /* @__PURE__ */ new Set());
    __privateAdd(this, _a3, 0);
    __privateAdd(this, _o2, /* @__PURE__ */ new Map());
    __privateAdd(this, _s, null);
    __privateAdd(this, _c, []);
    __privateAdd(this, _l, []);
    __privateAdd(this, _u, /* @__PURE__ */ new Set());
    __privateAdd(this, _d, /* @__PURE__ */ new Set());
    __privateAdd(this, _f2, /* @__PURE__ */ new Map());
    __privateAdd(this, _p, /* @__PURE__ */ new Set());
    __publicField(this, "is_fork", false);
    __privateAdd(this, _m, false);
    dn === null ? dn = this : (__privateSet(dn, _n2, this), __privateSet(this, _t2, dn)), dn = this;
  }
  skip_effect(e2) {
    __privateGet(this, _f2).has(e2) || __privateGet(this, _f2).set(e2, { d: [], m: [] }), __privateGet(this, _p).delete(e2);
  }
  unskip_effect(e2, t2 = (e3) => this.schedule(e3)) {
    var n2 = __privateGet(this, _f2).get(e2);
    if (n2) {
      __privateGet(this, _f2).delete(e2);
      for (var r2 of n2.d) P(r2, T), t2(r2);
      for (r2 of n2.m) P(r2, ce), t2(r2);
    }
    __privateGet(this, _p).add(e2);
  }
  capture(e2, t2, n2 = false) {
    e2.v !== E && !this.previous.has(e2) && this.previous.set(e2, e2.v), e2.f & 8388608 || (this.current.set(e2, [t2, n2]), I == null ? void 0 : I.set(e2, t2)), this.is_fork || (e2.v = t2);
  }
  activate() {
    F = this;
  }
  deactivate() {
    F = null, I = null;
  }
  flush() {
    try {
      hn = true, F = this, __privateMethod(this, _e_instances, g_fn).call(this);
    } finally {
      vn = 0, pn = null, gn = null, _n = null, hn = false, F = null, I = null, jn.clear();
    }
  }
  discard() {
    var _a6;
    for (let e2 of __privateGet(this, _i2)) e2(this);
    __privateGet(this, _i2).clear();
    for (let e2 of this.async_deriveds.values()) e2.reject(tn);
    __privateMethod(this, _e_instances, x_fn).call(this), (_a6 = __privateGet(this, _s)) == null ? void 0 : _a6.resolve();
  }
  register_created_effect(e2) {
    __privateGet(this, _l).push(e2);
  }
  increment(e2, t2) {
    var _a6;
    if (__privateSet(this, _a3, __privateGet(this, _a3) + 1), e2) {
      let e3 = (_a6 = __privateGet(this, _o2).get(t2)) != null ? _a6 : 0;
      __privateGet(this, _o2).set(t2, e3 + 1);
    }
  }
  decrement(e2, t2) {
    var _a6;
    if (--__privateWrapper(this, _a3)._, e2) {
      let e3 = (_a6 = __privateGet(this, _o2).get(t2)) != null ? _a6 : 0;
      e3 === 1 ? __privateGet(this, _o2).delete(t2) : __privateGet(this, _o2).set(t2, e3 - 1);
    }
    __privateGet(this, _m) || (__privateSet(this, _m, true), N(() => {
      __privateSet(this, _m, false), this.linked && this.flush();
    }));
  }
  transfer_effects(e2, t2) {
    for (let t3 of e2) __privateGet(this, _u).add(t3);
    for (let e3 of t2) __privateGet(this, _d).add(e3);
    e2.clear(), t2.clear();
  }
  oncommit(e2) {
    __privateGet(this, _r2).add(e2);
  }
  ondiscard(e2) {
    __privateGet(this, _i2).add(e2);
  }
  settled() {
    var _a6;
    return ((_a6 = __privateGet(this, _s)) != null ? _a6 : __privateSet(this, _s, ie())).promise;
  }
  static ensure() {
    if (F === null) {
      let t2 = F = new _b();
      !hn && !mn && N(() => {
        __privateGet(t2, _e2) || t2.flush();
      });
    }
    return F;
  }
  apply() {
    I = null;
  }
  schedule(e2) {
    var _a6;
    if (pn = e2, ((_a6 = e2.b) == null ? void 0 : _a6.is_pending) && e2.f & 16777228 && !(e2.f & 32768)) {
      e2.b.defer_effect(e2);
      return;
    }
    for (var t2 = e2; t2.parent !== null; ) {
      t2 = t2.parent;
      var n2 = t2.f;
      if (gn !== null && t2 === q && (W === null || !(W.f & 2))) return;
      if (n2 & 96) {
        if (!(n2 & 1024)) return;
        t2.f ^= w;
      }
    }
    __privateGet(this, _c).push(t2);
  }
}, _e2 = new WeakMap(), _t2 = new WeakMap(), _n2 = new WeakMap(), _r2 = new WeakMap(), _i2 = new WeakMap(), _a3 = new WeakMap(), _o2 = new WeakMap(), _s = new WeakMap(), _c = new WeakMap(), _l = new WeakMap(), _u = new WeakMap(), _d = new WeakMap(), _f2 = new WeakMap(), _p = new WeakMap(), _m = new WeakMap(), _e_instances = new WeakSet(), h_fn = function() {
  if (this.is_fork) return true;
  for (let n2 of __privateGet(this, _o2).keys()) {
    for (var e2 = n2, t2 = false; e2.parent !== null; ) {
      if (__privateGet(this, _f2).has(e2)) {
        t2 = true;
        break;
      }
      e2 = e2.parent;
    }
    if (!t2) return true;
  }
  return false;
}, g_fn = function() {
  var _a6, _b2, _c4, _d4;
  __privateSet(this, _e2, true), vn++ > 1e3 && (__privateMethod(this, _e_instances, x_fn).call(this), Sn());
  for (let e2 of __privateGet(this, _u)) __privateGet(this, _d).delete(e2), P(e2, T), this.schedule(e2);
  for (let e2 of __privateGet(this, _d)) P(e2, ce), this.schedule(e2);
  let t2 = __privateGet(this, _c);
  __privateSet(this, _c, []), this.apply();
  var n2 = gn = [], r2 = [], i2 = _n = [];
  for (let e2 of t2) try {
    __privateMethod(this, _e_instances, __fn).call(this, e2, n2, r2);
  } catch (t3) {
    throw On(e2), __privateMethod(this, _e_instances, h_fn).call(this) || this.discard(), t3;
  }
  if (F = null, i2.length > 0) {
    var a2 = _b.ensure();
    for (let e2 of i2) a2.schedule(e2);
  }
  if (gn = null, _n = null, __privateMethod(this, _e_instances, h_fn).call(this)) {
    __privateMethod(this, _e_instances, b_fn).call(this, r2), __privateMethod(this, _e_instances, b_fn).call(this, n2);
    for (let [e2, t3] of __privateGet(this, _f2)) Dn(e2, t3);
    i2.length > 0 && __privateMethod(_a6 = F, _e_instances, g_fn).call(_a6);
    return;
  }
  let o2 = __privateMethod(this, _e_instances, v_fn).call(this);
  if (o2) {
    __privateMethod(this, _e_instances, b_fn).call(this, r2), __privateMethod(this, _e_instances, b_fn).call(this, n2), __privateMethod(_b2 = o2, _e_instances, y_fn).call(_b2, this);
    return;
  }
  __privateGet(this, _u).clear(), __privateGet(this, _d).clear();
  for (let e2 of __privateGet(this, _r2)) e2(this);
  __privateGet(this, _r2).clear(), fn = this, wn(r2), wn(n2), fn = null, (_c4 = __privateGet(this, _s)) == null ? void 0 : _c4.resolve();
  var s2 = F;
  if (__privateGet(this, _a3) === 0 && (__privateGet(this, _c).length === 0 || s2 !== null) && __privateMethod(this, _e_instances, x_fn).call(this), __privateGet(this, _c).length > 0) {
    if (s2 !== null) {
      let e2 = s2;
      __privateGet(e2, _c).push(...__privateGet(this, _c).filter((t3) => !__privateGet(e2, _c).includes(t3)));
    } else s2 = this;
  }
  s2 !== null && (jn.clear(), __privateMethod(_d4 = s2, _e_instances, g_fn).call(_d4));
}, __fn = function(e2, t2, n2) {
  e2.f ^= w;
  for (var r2 = e2.first; r2 !== null; ) {
    var i2 = r2.f, a2 = !!(i2 & 96);
    if (!(a2 && i2 & 1024 || i2 & 8192 || __privateGet(this, _f2).has(r2)) && r2.fn !== null) {
      a2 ? r2.f ^= w : i2 & 4 ? t2.push(r2) : Kr(r2) && (i2 & 16 && __privateGet(this, _d).add(r2), Qr(r2));
      var o2 = r2.first;
      if (o2 !== null) {
        r2 = o2;
        continue;
      }
    }
    for (; r2 !== null; ) {
      var s2 = r2.next;
      if (s2 !== null) {
        r2 = s2;
        break;
      }
      r2 = r2.parent;
    }
  }
}, v_fn = function() {
  for (var e2 = __privateGet(this, _t2); e2 !== null; ) {
    if (!e2.is_fork) {
      for (let [t2, [, n2]] of this.current) if (e2.current.has(t2) && !n2) return e2;
    }
    e2 = __privateGet(e2, _t2);
  }
  return null;
}, y_fn = function(e2) {
  var _a6;
  for (let [t3, n2] of e2.current) !this.previous.has(t3) && e2.previous.has(t3) && this.previous.set(t3, e2.previous.get(t3)), this.current.set(t3, n2);
  for (let [t3, n2] of e2.async_deriveds) {
    let e3 = this.async_deriveds.get(t3);
    e3 && n2.promise.then(e3.resolve).catch(e3.reject);
  }
  e2.async_deriveds.clear(), this.transfer_effects(__privateGet(e2, _u), __privateGet(e2, _d));
  let t2 = (e3) => {
    var n2 = e3.reactions;
    if (n2 !== null && !(e3.f & 2 && !(e3.f & 6144))) for (let e4 of n2) {
      var r2 = e4.f;
      if (r2 & 2) t2(e4);
      else {
        var i2 = e4;
        r2 & 4194320 && !this.async_deriveds.has(i2) && (__privateGet(this, _d).delete(i2), P(i2, T), this.schedule(i2));
      }
    }
  };
  for (let e3 of this.current.keys()) t2(e3);
  this.oncommit(() => e2.discard()), __privateMethod(_a6 = e2, _e_instances, x_fn).call(_a6), F = this, __privateMethod(this, _e_instances, g_fn).call(this);
}, b_fn = function(e2) {
  for (var t2 = 0; t2 < e2.length; t2 += 1) Bt(e2[t2], __privateGet(this, _u), __privateGet(this, _d));
}, x_fn = function() {
  if (this.linked) {
    var e2 = __privateGet(this, _t2), t2 = __privateGet(this, _n2);
    e2 === null || __privateSet(e2, _n2, t2), t2 === null ? dn = e2 : __privateSet(t2, _t2, e2), this.linked = false;
  }
}, _b);
function xn(e2) {
  var t2 = mn;
  mn = true;
  try {
    var n2;
    for (e2 && (F !== null && !F.is_fork && F.flush(), n2 = e2()); ; ) {
      if (It(), F === null) return n2;
      F.flush();
    }
  } finally {
    mn = t2;
  }
}
function Sn() {
  try {
    it();
  } catch (e2) {
    or(e2, pn);
  }
}
var Cn = null;
function wn(e2) {
  var t2 = e2.length;
  if (t2 !== 0) {
    for (var n2 = 0; n2 < t2; ) {
      var r2 = e2[n2++];
      if (!(r2.f & 24576) && Kr(r2) && (Cn = /* @__PURE__ */ new Set(), Qr(r2), r2.deps === null && r2.first === null && r2.nodes === null && r2.teardown === null && r2.ac === null && Dr(r2), (Cn == null ? void 0 : Cn.size) > 0)) {
        jn.clear();
        for (let e3 of Cn) {
          if (e3.f & 24576) continue;
          let t3 = [e3], n3 = e3.parent;
          for (; n3 !== null; ) Cn.has(n3) && (Cn.delete(n3), t3.push(n3)), n3 = n3.parent;
          for (let e4 = t3.length - 1; e4 >= 0; e4--) {
            let n4 = t3[e4];
            n4.f & 24576 || Qr(n4);
          }
        }
        Cn.clear();
      }
    }
    Cn = null;
  }
}
function Tn(e2, t2) {
  if (e2.reactions !== null) for (let n2 of e2.reactions) {
    let e3 = n2.f;
    e3 & 2 ? Tn(n2, t2) : e3 & 131072 && (P(n2, T), t2.add(n2));
  }
}
function En(e2) {
  F.schedule(e2);
}
function Dn(e2, t2) {
  if (!(e2.f & 32 && e2.f & 1024)) {
    e2.f & 2048 ? t2.d.push(e2) : e2.f & 4096 && t2.m.push(e2), P(e2, w);
    for (var n2 = e2.first; n2 !== null; ) Dn(n2, t2), n2 = n2.next;
  }
}
function On(e2) {
  P(e2, w);
  for (var t2 = e2.first; t2 !== null; ) On(t2), t2 = t2.next;
}
function kn(e2) {
  Xe(`fork`), F !== null && ot();
  var t2 = bn.ensure();
  t2.is_fork = true, I = /* @__PURE__ */ new Map();
  var n2 = false, r2 = t2.settled();
  return xn(e2), { commit: async () => {
    if (n2) {
      await r2;
      return;
    }
    t2.linked || at(), n2 = true, t2.is_fork = false;
    for (var [e3, [i2]] of t2.current) e3.v = i2, e3.wv = Gr();
    xn(() => {
      var e4 = /* @__PURE__ */ new Set();
      for (var n3 of t2.current.keys()) Tn(n3, e4);
      Mn(e4), Rn();
    }), t2.flush(), await r2;
  }, discard: () => {
    for (var e3 of t2.current.keys()) e3.wv = Gr();
    !n2 && t2.linked && t2.discard();
  } };
}
var An = /* @__PURE__ */ new Set(), jn = /* @__PURE__ */ new Map();
function Mn(e2) {
  An = e2;
}
var Nn = false;
function Pn(e2, t2) {
  return { f: 0, v: e2, reactions: null, equals: qe, rv: 0, wv: 0 };
}
function Fn(e2, t2) {
  let n2 = Pn(e2, t2);
  return zr(n2), n2;
}
function In(e2, t2 = false, n2 = true) {
  let r2 = Pn(e2);
  return t2 || (r2.equals = Ye), r2;
}
function L(e2, t2, n2 = false) {
  return W !== null && (!G || W.f & 131072) && Nt() && W.f & 4325394 && (Rr === null || !Rr.has(e2)) && pt(), Ln(e2, n2 ? Hn(t2) : t2, _n);
}
function Ln(e2, t2, n2 = null) {
  if (!e2.equals(t2)) {
    Fr ? jn.set(e2, t2) : jn.has(e2) || jn.set(e2, e2.v);
    var r2 = bn.ensure();
    if (r2.capture(e2, t2), e2.f & 2) {
      let t3 = e2;
      e2.f & 2048 && sn(t3), I === null && Rt(t3);
    }
    e2.wv = Gr(), Vn(e2, T, n2), Nt() && q !== null && q.f & 1024 && !(q.f & 96) && (X === null ? Br([e2]) : X.push(e2)), !r2.is_fork && An.size > 0 && !Nn && Rn();
  }
  return t2;
}
function Rn() {
  Nn = false;
  for (let e2 of An) {
    e2.f & 1024 && P(e2, ce);
    let t2;
    try {
      t2 = Kr(e2);
    } catch {
      t2 = true;
    }
    t2 && Qr(e2);
  }
  An.clear();
}
function zn(e2, t2 = 1) {
  var n2 = Z(e2), r2 = t2 === 1 ? n2++ : n2--;
  return L(e2, n2), r2;
}
function Bn(e2) {
  L(e2, e2.v + 1);
}
function Vn(e2, t2, n2) {
  var r2 = e2.reactions;
  if (r2 !== null) for (var i2 = Nt(), a2 = r2.length, o2 = 0; o2 < a2; o2++) {
    var s2 = r2[o2], c2 = s2.f;
    if (i2 || s2 !== q) {
      var l2 = (c2 & T) === 0;
      if (l2 && P(s2, t2), c2 & 131072) An.add(s2);
      else if (c2 & 2) {
        var u2 = s2;
        I == null ? void 0 : I.delete(u2), c2 & 65536 || (c2 & 512 && (q === null || !(q.f & 2097152)) && (s2.f |= ve), Vn(u2, ce, n2));
      } else if (l2) {
        var d2 = s2;
        c2 & 16 && Cn !== null && Cn.add(d2), n2 === null ? En(d2) : n2.push(d2);
      }
    }
  }
}
function Hn(e2) {
  if (typeof e2 != `object` || !e2 || Se in e2 || Ce in e2) return e2;
  let t2 = S(e2);
  if (t2 !== b && t2 !== x) return e2;
  var n2 = /* @__PURE__ */ new Map(), r2 = p(e2), i2 = Fn(0), a2 = null, o2 = Ur, s2 = (e3) => {
    if (Ur === o2) return e3();
    var t3 = W, n3 = Ur;
    K(null), Wr(o2);
    var r3 = e3();
    return K(t3), Wr(n3), r3;
  };
  return r2 && n2.set(`length`, Fn(e2.length, a2)), new Proxy(e2, { defineProperty(e3, t3, r3) {
    (!(`value` in r3) || r3.configurable === false || r3.enumerable === false || r3.writable === false) && dt();
    var i3 = n2.get(t3);
    return i3 === void 0 ? s2(() => {
      var e4 = Fn(r3.value, a2);
      return n2.set(t3, e4), e4;
    }) : L(i3, r3.value, true), true;
  }, deleteProperty(e3, t3) {
    var r3 = n2.get(t3);
    if (r3 === void 0) {
      if (t3 in e3) {
        let e4 = s2(() => Fn(E, a2));
        n2.set(t3, e4), Bn(i2);
      }
    } else L(r3, E), Bn(i2);
    return true;
  }, get(t3, r3, i3) {
    var _a6;
    if (r3 === Se) return e2;
    var o3 = n2.get(r3), c2 = r3 in t3;
    if (o3 === void 0 && (!c2 || ((_a6 = v(t3, r3)) == null ? void 0 : _a6.writable)) && (o3 = s2(() => Fn(Hn(c2 ? t3[r3] : E), a2)), n2.set(r3, o3)), o3 !== void 0) {
      var l2 = Z(o3);
      return l2 === E ? void 0 : l2;
    }
    return Reflect.get(t3, r3, i3);
  }, getOwnPropertyDescriptor(e3, t3) {
    var r3 = Reflect.getOwnPropertyDescriptor(e3, t3);
    if (r3 && `value` in r3) {
      var i3 = n2.get(t3);
      i3 && (r3.value = Z(i3));
    } else if (r3 === void 0) {
      var a3 = n2.get(t3), o3 = a3 == null ? void 0 : a3.v;
      if (a3 !== void 0 && o3 !== E) return { enumerable: true, configurable: true, value: o3, writable: true };
    }
    return r3;
  }, has(e3, t3) {
    var _a6;
    if (t3 === Se) return true;
    var r3 = n2.get(t3), i3 = r3 !== void 0 && r3.v !== E || Reflect.has(e3, t3);
    return (r3 !== void 0 || q !== null && (!i3 || ((_a6 = v(e3, t3)) == null ? void 0 : _a6.writable))) && (r3 === void 0 && (r3 = s2(() => Fn(i3 ? Hn(e3[t3]) : E, a2)), n2.set(t3, r3)), Z(r3) === E) ? false : i3;
  }, set(e3, t3, o3, c2) {
    var _a6;
    var l2 = n2.get(t3), u2 = t3 in e3;
    if (r2 && t3 === `length`) for (var d2 = o3; d2 < l2.v; d2 += 1) {
      var f2 = n2.get(d2 + ``);
      f2 === void 0 ? d2 in e3 && (f2 = s2(() => Fn(E, a2)), n2.set(d2 + ``, f2)) : L(f2, E);
    }
    if (l2 === void 0) (!u2 || ((_a6 = v(e3, t3)) == null ? void 0 : _a6.writable)) && (l2 = s2(() => Fn(void 0, a2)), L(l2, Hn(o3)), n2.set(t3, l2));
    else {
      u2 = l2.v !== E;
      var p2 = s2(() => Hn(o3));
      L(l2, p2);
    }
    var m2 = Reflect.getOwnPropertyDescriptor(e3, t3);
    if ((m2 == null ? void 0 : m2.set) && m2.set.call(c2, o3), !u2) {
      if (r2 && typeof t3 == `string`) {
        var h2 = n2.get(`length`), g2 = Number(t3);
        Number.isInteger(g2) && g2 >= h2.v && L(h2, g2 + 1);
      }
      Bn(i2);
    }
    return true;
  }, ownKeys(e3) {
    Z(i2);
    var t3 = Reflect.ownKeys(e3).filter((e4) => {
      var t4 = n2.get(e4);
      return t4 === void 0 || t4.v !== E;
    });
    for (var [r3, a3] of n2) a3.v !== E && !(r3 in e3) && t3.push(r3);
    return t3;
  }, setPrototypeOf() {
    ft();
  } });
}
function Un(e2) {
  try {
    if (typeof e2 == `object` && e2 && Se in e2) return e2[Se];
  } catch {
  }
  return e2;
}
function Wn(e2, t2) {
  return Object.is(Un(e2), Un(t2));
}
var Gn, Kn, qn, Jn, Yn;
function Xn() {
  if (Gn === void 0) {
    Gn = window, Kn = document, qn = /Firefox/.test(navigator.userAgent);
    var e2 = Element.prototype, t2 = Node.prototype, n2 = Text.prototype;
    Jn = v(t2, `firstChild`).get, Yn = v(t2, `nextSibling`).get, ee(e2) && (e2[Oe] = void 0, e2[De] = null, e2[ke] = void 0, e2.__e = void 0), ee(n2) && (n2[Ae] = void 0);
  }
}
function R(e2 = ``) {
  return document.createTextNode(e2);
}
function z(e2) {
  return Jn.call(e2);
}
function B(e2) {
  return Yn.call(e2);
}
function Zn(e2, t2) {
  if (!D) return z(e2);
  var n2 = z(k);
  if (n2 === null) n2 = k.appendChild(R());
  else if (t2 && n2.nodeType !== 3) {
    var r2 = R();
    return n2 == null ? void 0 : n2.before(r2), A(r2), r2;
  }
  return t2 && ir(n2), A(n2), n2;
}
function Qn(e2, t2 = false) {
  if (!D) {
    var n2 = z(e2);
    return n2 instanceof Comment && n2.data === `` ? B(n2) : n2;
  }
  if (t2) {
    if ((k == null ? void 0 : k.nodeType) !== 3) {
      var r2 = R();
      return k == null ? void 0 : k.before(r2), A(r2), r2;
    }
    ir(k);
  }
  return k;
}
function $n(e2, t2 = false) {
  if (!D) return z(e2);
  var n2 = Zn(e2, t2);
  return Ue(e2), n2;
}
function er(e2, t2 = 1, n2 = false) {
  let r2 = D ? k : e2;
  for (var i2; t2--; ) i2 = r2, r2 = B(r2);
  if (!D) return r2;
  if (n2) {
    if ((r2 == null ? void 0 : r2.nodeType) !== 3) {
      var a2 = R();
      return r2 === null ? i2 == null ? void 0 : i2.after(a2) : r2.before(a2), A(a2), a2;
    }
    ir(r2);
  }
  return A(r2), r2;
}
function tr(e2) {
  e2.textContent = ``;
}
function nr() {
  return false;
}
function rr(e2, t2, n2) {
  return t2 == null || t2 === `http://www.w3.org/1999/xhtml` ? n2 ? document.createElement(e2, { is: n2 }) : document.createElement(e2) : n2 ? document.createElementNS(t2, e2, { is: n2 }) : document.createElementNS(t2, e2);
}
function ir(e2) {
  if (e2.nodeValue.length < 65536) return;
  let t2 = e2.nextSibling;
  for (; t2 !== null && t2.nodeType === 3; ) t2.remove(), e2.nodeValue += t2.nodeValue, t2 = e2.nextSibling;
}
function ar(e2) {
  var t2 = q;
  if (t2 === null) return W.f |= xe, e2;
  if (!(t2.f & 32768) && !(t2.f & 4)) throw e2;
  or(e2, t2);
}
function or(e2, t2) {
  if (!(t2 !== null && t2.f & 16384)) {
    for (; t2 !== null; ) {
      if (t2.f & 128 && !(t2.f & 33570816)) {
        if (!(t2.f & 32768)) throw e2;
        try {
          t2.b.error(e2);
          return;
        } catch (t3) {
          e2 = t3;
        }
      }
      t2 = t2.parent;
    }
    throw e2;
  }
}
function sr(e2) {
  q === null && (W === null && rt(e2), nt()), Fr && tt(e2);
}
function cr(e2, t2) {
  var n2 = t2.last;
  n2 === null ? t2.last = t2.first = e2 : (n2.next = e2, e2.prev = n2, t2.last = e2);
}
function V(e2, t2) {
  var _a6;
  var n2 = q;
  n2 !== null && n2.f & 8192 && (e2 |= le);
  var r2 = { ctx: M, deps: null, nodes: null, f: e2 | T | 512, first: null, fn: t2, last: null, next: null, parent: n2, b: n2 && n2.b, prev: null, teardown: null, wv: 0, ac: null };
  F == null ? void 0 : F.register_created_effect(r2);
  var i2 = r2;
  if (e2 & 4) gn === null ? bn.ensure().schedule(r2) : gn.push(r2);
  else if (t2 !== null) {
    try {
      Qr(r2);
    } catch (e3) {
      throw U(r2), e3;
    }
    i2.deps === null && i2.teardown === null && i2.nodes === null && i2.first === i2.last && !(i2.f & 524288) && (i2 = i2.first, e2 & 16 && e2 & 65536 && i2 !== null && (i2.f |= pe));
  }
  if (i2 !== null && (i2.parent = n2, n2 !== null && cr(i2, n2), W !== null && W.f & 2 && !(e2 & 64))) {
    var a2 = W;
    ((_a6 = a2.effects) != null ? _a6 : a2.effects = []).push(i2);
  }
  return r2;
}
function lr() {
  return W !== null && !G;
}
function ur(e2) {
  let t2 = V(8, null);
  return P(t2, w), t2.teardown = e2, t2;
}
function dr(e2) {
  var _a6;
  sr(`$effect`);
  var t2 = q.f;
  if (!W && t2 & 32 && M !== null && !M.i) {
    var n2 = M;
    ((_a6 = n2.e) != null ? _a6 : n2.e = []).push(e2);
  } else return fr(e2);
}
function fr(e2) {
  return V(4 | ge, e2);
}
function pr(e2) {
  return sr(`$effect.pre`), V(8 | ge, e2);
}
function mr(e2) {
  bn.ensure();
  let t2 = V(64 | he, e2);
  return () => {
    U(t2);
  };
}
function hr(e2) {
  bn.ensure();
  let t2 = V(64 | he, e2);
  return (e3 = {}) => new Promise((n2) => {
    e3.outro ? Or(t2, () => {
      U(t2), n2(void 0);
    }) : (U(t2), n2(void 0));
  });
}
function gr(e2) {
  return V(4, e2);
}
function _r(e2) {
  return V(be | he, e2);
}
function vr(e2, t2 = 0) {
  return V(8 | t2, e2);
}
function yr(e2, t2 = [], n2 = [], r2 = []) {
  Xt(r2, t2, n2, (t3) => {
    V(8, () => {
      e2(...t3.map(Z));
    });
  });
}
function br(e2, t2 = [], n2 = [], r2 = []) {
  Xt(r2, t2, n2, (t3) => {
    V(4, () => e2(...t3.map(Z)));
  });
}
function xr(e2, t2 = 0) {
  return V(16 | t2, e2);
}
function Sr(e2, t2 = 0) {
  return V(se | t2, e2);
}
function H(e2) {
  return V(32 | he, e2);
}
function Cr(e2) {
  var t2 = e2.teardown;
  if (t2 !== null) {
    let n2 = Fr, r2 = W;
    Ir(true), K(null);
    try {
      t2.call(null);
    } catch (t3) {
      or(t3, e2.parent);
    } finally {
      Ir(n2), K(r2);
    }
  }
}
function wr(e2, t2 = false) {
  var n2 = e2.first;
  for (e2.first = e2.last = null; n2 !== null; ) {
    let e3 = n2.ac;
    e3 !== null && Jt(() => {
      e3.abort(Me);
    });
    var r2 = n2.next;
    n2.f & 64 ? n2.parent = null : U(n2, t2), n2 = r2;
  }
}
function Tr(e2) {
  for (var t2 = e2.first; t2 !== null; ) {
    var n2 = t2.next;
    t2.f & 32 || U(t2), t2 = n2;
  }
}
function U(e2, t2 = true) {
  var n2 = false;
  (t2 || e2.f & 262144) && e2.nodes !== null && e2.nodes.end !== null && (Er(e2.nodes.start, e2.nodes.end), n2 = true), e2.f |= fe, wr(e2, t2 && !n2), Zr(e2, 0);
  var r2 = e2.nodes && e2.nodes.t;
  if (r2 !== null) for (let e3 of r2) e3.stop();
  Cr(e2), e2.f ^= fe, e2.f |= ue;
  var i2 = e2.parent;
  i2 !== null && i2.first !== null && Dr(e2), e2.next = e2.prev = e2.teardown = e2.ctx = e2.deps = e2.fn = e2.nodes = e2.ac = e2.b = null;
}
function Er(e2, t2) {
  for (; e2 !== null; ) {
    var n2 = e2 === t2 ? null : B(e2);
    e2.remove(), e2 = n2;
  }
}
function Dr(e2) {
  var t2 = e2.parent, n2 = e2.prev, r2 = e2.next;
  n2 !== null && (n2.next = r2), r2 !== null && (r2.prev = n2), t2 !== null && (t2.first === e2 && (t2.first = r2), t2.last === e2 && (t2.last = n2));
}
function Or(e2, t2, n2 = true) {
  var r2 = [];
  e2.f |= 256, kr(e2, r2, true);
  var i2 = () => {
    n2 && U(e2), t2 && t2();
  }, a2 = r2.length;
  if (a2 > 0) {
    var o2 = () => --a2 || i2();
    for (var s2 of r2) s2.out(o2);
  } else i2();
}
function kr(e2, t2, n2) {
  if (!(e2.f & 8192)) {
    e2.f ^= le;
    var r2 = e2.nodes && e2.nodes.t;
    if (r2 !== null) for (let e3 of r2) (e3.is_global || n2) && t2.push(e3);
    for (var i2 = e2.first; i2 !== null; ) {
      var a2 = i2.next;
      if (!(i2.f & 64)) {
        var o2 = !!(i2.f & 65536) || !!(i2.f & 32) && !!(e2.f & 16);
        kr(i2, t2, o2 ? n2 : false);
      }
      i2 = a2;
    }
  }
}
function Ar(e2) {
  e2.f &= -257, jr(e2, true);
}
function jr(e2, t2) {
  if (!(e2.f & 256) && e2.f & 8192) {
    e2.f ^= le, e2.f & 1024 || (P(e2, T), bn.ensure().schedule(e2));
    for (var n2 = e2.first; n2 !== null; ) {
      var r2 = n2.next, i2 = !!(n2.f & 65536) || !!(n2.f & 32);
      jr(n2, i2 ? t2 : false), n2 = r2;
    }
    var a2 = e2.nodes && e2.nodes.t;
    if (a2 !== null) for (let e3 of a2) (e3.is_global || t2) && e3.in();
  }
}
function Mr(e2, t2) {
  if (e2.nodes) for (var n2 = e2.nodes.start, r2 = e2.nodes.end; n2 !== null; ) {
    var i2 = n2 === r2 ? null : B(n2);
    t2.append(n2), n2 = i2;
  }
}
var Nr = null, Pr = false, Fr = false;
function Ir(e2) {
  Fr = e2;
}
var W = null, G = false;
function K(e2) {
  W = e2;
}
var q = null;
function Lr(e2) {
  q = e2;
}
var Rr = null;
function zr(e2) {
  W !== null && (Rr != null ? Rr : Rr = /* @__PURE__ */ new Set()).add(e2);
}
var J = null, Y = 0, X = null;
function Br(e2) {
  X = e2;
}
var Vr = 1, Hr = 0, Ur = Hr;
function Wr(e2) {
  Ur = e2;
}
function Gr() {
  return ++Vr;
}
function Kr(e2) {
  var t2 = e2.f;
  if (t2 & 2048) return true;
  if (t2 & 2 && (e2.f &= ~ve), t2 & 4096) {
    for (var n2 = e2.deps, r2 = n2.length, i2 = 0; i2 < r2; i2++) {
      var a2 = n2[i2];
      if (Kr(a2) && cn(a2), a2.wv > e2.wv) return true;
    }
    t2 & 512 && I === null && P(e2, w);
  }
  return false;
}
function qr(e2, t2, n2 = true) {
  var r2 = e2.reactions;
  if (r2 !== null && !(Rr !== null && Rr.has(e2))) for (var i2 = 0; i2 < r2.length; i2++) {
    var a2 = r2[i2];
    a2.f & 2 ? qr(a2, t2, false) : t2 === a2 && (n2 ? P(a2, T) : a2.f & 1024 && P(a2, ce), En(a2));
  }
}
function Jr(e2) {
  var t2 = J, n2 = Y, r2 = X, i2 = W, a2 = Rr, o2 = M, s2 = G, c2 = Ur, l2 = e2.f;
  J = null, Y = 0, X = null, W = l2 & 96 ? null : e2, Rr = null, wt(e2.ctx), G = false, Ur = ++Hr, e2.ac !== null && (Jt(() => {
    e2.ac.abort(Me);
  }), e2.ac = null);
  try {
    e2.f |= ye;
    var u2 = e2.fn, d2 = u2();
    e2.f |= de;
    var f2 = Yr(e2);
    if (Nt() && X !== null && !G && f2 !== null && !(e2.f & 6146)) for (var p2 = 0; p2 < X.length; p2++) qr(X[p2], e2);
    if (i2 !== null && i2 !== e2) {
      if (Hr++, i2.deps !== null) for (let e3 = 0; e3 < n2; e3 += 1) i2.deps[e3].rv = Hr;
      if (t2 !== null) for (let e3 of t2) e3.rv = Hr;
      X !== null && (r2 === null ? r2 = X : r2.push(...X));
    }
    return e2.f & 8388608 && (e2.f ^= xe), d2;
  } catch (t3) {
    return Yr(e2), ar(t3);
  } finally {
    e2.f ^= ye, J = t2, Y = n2, X = r2, W = i2, Rr = a2, wt(o2), G = s2, Ur = c2;
  }
}
function Yr(e2) {
  var _a6, _b2;
  var t2 = e2.deps, n2 = F == null ? void 0 : F.is_fork;
  if (J !== null) {
    var r2;
    if (n2 || Zr(e2, Y), t2 !== null && Y > 0) for (t2.length = Y + J.length, r2 = 0; r2 < J.length; r2++) t2[Y + r2] = J[r2];
    else e2.deps = t2 = J;
    if (lr() && e2.f & 512) for (r2 = Y; r2 < t2.length; r2++) ((_b2 = (_a6 = t2[r2]).reactions) != null ? _b2 : _a6.reactions = []).push(e2);
  } else !n2 && t2 !== null && Y < t2.length && (Zr(e2, Y), t2.length = Y);
  return t2;
}
function Xr(e2, t2) {
  let n2 = t2.reactions;
  if (n2 !== null) {
    var r2 = m.call(n2, e2);
    if (r2 !== -1) {
      var i2 = n2.length - 1;
      i2 === 0 ? n2 = t2.reactions = null : (n2[r2] = n2[i2], n2.pop());
    }
  }
  if (n2 === null && t2.f & 2 && (J === null || !h.call(J, t2))) {
    var a2 = t2;
    a2.f & 512 && (a2.f ^= 512, a2.f &= ~ve), a2.v !== E && Rt(a2), a2.ac !== null && Jt(() => {
      a2.ac.abort(Me), a2.ac = null, P(a2, T);
    }), ln(a2), Zr(a2, 0);
  }
}
function Zr(e2, t2) {
  var n2 = e2.deps;
  if (n2 !== null) for (var r2 = t2; r2 < n2.length; r2++) Xr(e2, n2[r2]);
}
function Qr(e2) {
  var t2 = e2.f;
  if (!(t2 & 16384)) {
    P(e2, w);
    var n2 = q, r2 = Pr;
    q = e2, Pr = !(t2 & 96);
    try {
      t2 & 16777232 ? Tr(e2) : wr(e2), Cr(e2);
      var i2 = Jr(e2);
      e2.teardown = typeof i2 == `function` ? i2 : null, e2.wv = Vr;
    } finally {
      Pr = r2, q = n2;
    }
  }
}
async function $r() {
  await Promise.resolve(), xn();
}
function ei() {
  return bn.ensure().settled();
}
function Z(e2) {
  var _a6;
  var t2 = !!(e2.f & 2);
  if (Nr == null ? void 0 : Nr.add(e2), W !== null && !G && !(q !== null && q.f & 16384) && (Rr === null || !Rr.has(e2))) {
    var n2 = W.deps;
    if (W.f & 2097152) e2.rv < Hr && (e2.rv = Hr, J === null && n2 !== null && n2[Y] === e2 ? Y++ : J === null ? J = [e2] : J.push(e2));
    else {
      (_a6 = W.deps) != null ? _a6 : W.deps = [], h.call(W.deps, e2) || W.deps.push(e2);
      var r2 = e2.reactions;
      r2 === null ? e2.reactions = [W] : h.call(r2, W) || r2.push(W);
    }
  }
  if (Fr && jn.has(e2)) return jn.get(e2);
  if (t2) {
    var i2 = e2;
    if (Fr) {
      var a2 = i2.v;
      return (!(i2.f & 1024) && i2.reactions !== null || ni(i2)) && (a2 = sn(i2)), jn.set(i2, a2), a2;
    }
    var o2 = !(i2.f & 512) && !G && W !== null && (Pr || !!(W.f & 512)), s2 = (i2.f & de) === 0;
    Kr(i2) && (o2 && (i2.f |= 512), cn(i2)), o2 && !s2 && (un(i2), ti(i2));
  }
  if (I == null ? void 0 : I.has(e2)) return I.get(e2);
  if (e2.f & 8388608) throw e2.v;
  return e2.v;
}
function ti(e2) {
  var _a6;
  if (e2.f |= 512, e2.deps !== null) for (let t2 of e2.deps) ((_a6 = t2.reactions) != null ? _a6 : t2.reactions = []).push(e2), t2.f & 2 && !(t2.f & 512) && (un(t2), ti(t2));
}
function ni(e2) {
  if (e2.v === E) return true;
  if (e2.deps === null) return false;
  for (let t2 of e2.deps) if (jn.has(t2) || t2.f & 2 && ni(t2)) return true;
  return false;
}
function Q(e2) {
  var t2 = G;
  try {
    return G = true, e2();
  } finally {
    G = t2;
  }
}
function ri(e2) {
  if (!(typeof e2 != `object` || !e2 || e2 instanceof EventTarget)) {
    if (Se in e2) ii(e2);
    else if (!Array.isArray(e2)) for (let t2 in e2) {
      let n2 = e2[t2];
      typeof n2 == `object` && n2 && Se in n2 && ii(n2);
    }
  }
}
function ii(e2, t2 = /* @__PURE__ */ new Set()) {
  if (typeof e2 == `object` && e2 && !(e2 instanceof EventTarget) && !t2.has(e2)) {
    t2.add(e2), e2 instanceof Date && e2.getTime();
    for (let n3 in e2) try {
      ii(e2[n3], t2);
    } catch {
    }
    let n2 = S(e2);
    if (n2 !== Object.prototype && n2 !== Array.prototype && n2 !== Map.prototype && n2 !== Set.prototype && n2 !== Date.prototype) {
      let t3 = y(n2);
      for (let n3 in t3) {
        let r2 = t3[n3].get;
        if (r2) try {
          r2.call(e2);
        } catch {
        }
      }
    }
  }
}
function ai(e2) {
  return e2.endsWith(`capture`) && e2 !== `gotpointercapture` && e2 !== `lostpointercapture`;
}
var oi = [`beforeinput`, `click`, `change`, `dblclick`, `contextmenu`, `focusin`, `focusout`, `input`, `keydown`, `keyup`, `mousedown`, `mousemove`, `mouseout`, `mouseover`, `mouseup`, `pointerdown`, `pointermove`, `pointerout`, `pointerover`, `pointerup`, `touchend`, `touchmove`, `touchstart`];
function si(e2) {
  return oi.includes(e2);
}
var ci = `allowfullscreen.async.autofocus.autoplay.checked.controls.default.disabled.formnovalidate.indeterminate.inert.ismap.loop.multiple.muted.nomodule.novalidate.open.playsinline.readonly.required.reversed.seamless.selected.webkitdirectory.defer.disablepictureinpicture.disableremoteplayback`.split(`.`), li = { formnovalidate: `formNoValidate`, ismap: `isMap`, nomodule: `noModule`, playsinline: `playsInline`, readonly: `readOnly`, defaultvalue: `defaultValue`, defaultchecked: `defaultChecked`, srcobject: `srcObject`, novalidate: `noValidate`, allowfullscreen: `allowFullscreen`, disablepictureinpicture: `disablePictureInPicture`, disableremoteplayback: `disableRemotePlayback` };
function ui(e2) {
  var _a6;
  return e2 = e2.toLowerCase(), (_a6 = li[e2]) != null ? _a6 : e2;
}
[...ci];
var di = [`touchstart`, `touchmove`];
function fi(e2) {
  return di.includes(e2);
}
var pi = [`textarea`, `script`, `style`, `title`];
function mi(e2) {
  return pi.includes(e2);
}
var hi = Symbol(`events`), gi = /* @__PURE__ */ new Set(), _i = /* @__PURE__ */ new Set();
function vi(e2) {
  if (!D) return;
  e2.removeAttribute(`onload`), e2.removeAttribute(`onerror`);
  let t2 = e2.__e;
  t2 !== void 0 && (e2.__e = void 0, queueMicrotask(() => {
    e2.isConnected && e2.dispatchEvent(t2);
  }));
}
function yi(e2, t2, n2, r2 = {}) {
  function i2(e3) {
    if (r2.capture || Ei.call(t2, e3), !e3.cancelBubble) return Jt(() => n2 == null ? void 0 : n2.call(this, e3));
  }
  return e2.startsWith(`pointer`) || e2.startsWith(`touch`) || e2 === `wheel` ? N(() => {
    t2.addEventListener(e2, i2, r2);
  }) : t2.addEventListener(e2, i2, r2), i2;
}
function bi(e2, t2, n2, r2 = {}) {
  var i2 = yi(t2, e2, n2, r2);
  return () => {
    e2.removeEventListener(t2, i2, r2);
  };
}
function xi(e2, t2, n2, r2, i2) {
  var a2 = { capture: r2, passive: i2 }, o2 = yi(e2, t2, n2, a2);
  (t2 === document.body || t2 === window || t2 === document || t2 instanceof HTMLMediaElement) && ur(() => {
    t2.removeEventListener(e2, o2, a2);
  });
}
function Si(e2, t2, n2) {
  var _a6;
  ((_a6 = t2[hi]) != null ? _a6 : t2[hi] = {})[e2] = n2;
}
function Ci(e2) {
  for (var t2 = 0; t2 < e2.length; t2++) gi.add(e2[t2]);
  for (var n2 of _i) n2(e2);
}
var wi = null, Ti = false;
function Ei(e2) {
  var _a6, _b2;
  var t2 = this, n2 = t2.ownerDocument, r2 = e2.type, i2 = ((_a6 = e2.composedPath) == null ? void 0 : _a6.call(e2)) || [], a2 = i2[0] || e2.target;
  wi = e2, Ti || (Ti = true, setTimeout(() => {
    Ti = false, wi = null;
  }));
  var o2 = 0, s2 = wi === e2 && e2[hi];
  if (s2) {
    var c2 = i2.indexOf(s2);
    if (c2 !== -1 && (t2 === document || t2 === window)) {
      e2[hi] = t2;
      return;
    }
    var l2 = i2.indexOf(t2);
    if (l2 === -1) return;
    c2 <= l2 && (o2 = c2);
  }
  if (a2 = i2[o2] || e2.target, a2 !== t2) {
    _(e2, `currentTarget`, { configurable: true, get() {
      return a2 || n2;
    } });
    var u2 = W, d2 = q;
    K(null), Lr(null);
    try {
      for (var f2, p2 = []; a2 !== null && a2 !== t2; ) {
        try {
          var m2 = (_b2 = a2[hi]) == null ? void 0 : _b2[r2];
          m2 != null && (!a2.disabled || e2.target === a2) && m2.call(a2, e2);
        } catch (e3) {
          f2 ? p2.push(e3) : f2 = e3;
        }
        if (e2.cancelBubble) break;
        o2++, a2 = o2 < i2.length ? i2[o2] : null;
      }
      if (f2) {
        for (let e3 of p2) queueMicrotask(() => {
          throw e3;
        });
        throw f2;
      }
    } finally {
      e2[hi] = t2, delete e2.currentTarget, K(u2), Lr(d2);
    }
  }
}
var Di = ((_c2 = globalThis == null ? void 0 : globalThis.window) == null ? void 0 : _c2.trustedTypes) && globalThis.window.trustedTypes.createPolicy(`svelte-trusted-html`, { createHTML: (e2) => e2 });
function Oi(e2) {
  var _a6;
  return (_a6 = Di == null ? void 0 : Di.createHTML(e2)) != null ? _a6 : e2;
}
function ki(e2) {
  var t2 = rr(`template`);
  return t2.innerHTML = Oi(e2.replaceAll(`<!>`, `<!---->`)), t2.content;
}
function $(e2, t2) {
  var n2 = q;
  n2.nodes === null && (n2.nodes = { start: e2, end: t2, a: null, t: null });
}
function Ai(e2, t2) {
  var n2 = !!(t2 & 1), r2 = !!(t2 & 2), i2, a2 = !e2.startsWith(`<!>`);
  return () => {
    if (D) return $(k, null), k;
    i2 === void 0 && (i2 = ki(a2 ? e2 : `<!>` + e2), n2 || (i2 = z(i2)));
    var t3 = r2 || qn ? document.importNode(i2, true) : i2.cloneNode(true);
    if (n2) {
      var o2 = z(t3), s2 = t3.lastChild;
      $(o2, s2);
    } else $(t3, t3);
    return t3;
  };
}
function ji(e2, t2, n2 = `svg`) {
  var r2 = !e2.startsWith(`<!>`), i2 = !!(t2 & 1), a2 = `<${n2}>${r2 ? e2 : `<!>` + e2}</${n2}>`, o2;
  return () => {
    if (D) return $(k, null), k;
    if (!o2) {
      var e3 = z(ki(a2));
      if (i2) for (o2 = document.createDocumentFragment(); z(e3); ) o2.appendChild(z(e3));
      else o2 = z(e3);
    }
    var t3 = o2.cloneNode(true);
    if (i2) {
      var n3 = z(t3), r3 = t3.lastChild;
      $(n3, r3);
    } else $(t3, t3);
    return t3;
  };
}
function Mi(e2, t2) {
  return ji(e2, t2, `svg`);
}
function Ni(e2 = ``) {
  if (!D) {
    var t2 = R(e2 + ``);
    return $(t2, t2), t2;
  }
  var n2 = k;
  return n2.nodeType === 3 ? ir(n2) : (n2.before(n2 = R()), A(n2)), $(n2, n2), n2;
}
function Pi() {
  if (D) return $(k, null), k;
  var e2 = document.createDocumentFragment(), t2 = document.createComment(``), n2 = R();
  return e2.append(t2, n2), $(t2, n2), e2;
}
function Fi(e2, t2) {
  if (D) {
    var n2 = q;
    (!(n2.f & 32768) || n2.nodes.end === null) && (n2.nodes.end = k), j();
    return;
  }
  e2 !== null && e2.before(t2);
}
function Ii() {
  var _a6, _b2, _c4, _d4;
  if (D && k && k.nodeType === 8 && ((_a6 = k.textContent) == null ? void 0 : _a6.startsWith(`$`))) {
    let e2 = k.textContent.substring(1);
    return j(), e2;
  }
  return (_d4 = (_c4 = (_b2 = window.__svelte) != null ? _b2 : window.__svelte = {}).uid) != null ? _d4 : _c4.uid = 1, `c${window.__svelte.uid++}`;
}
function Li(e2) {
  let t2 = 0, n2 = Pn(0), r2;
  return () => {
    lr() && (Z(n2), vr(() => (t2 === 0 && (r2 = Q(() => e2(() => Bn(n2)))), t2 += 1, () => {
      N(() => {
        --t2, t2 === 0 && (r2 == null ? void 0 : r2(), r2 = void 0, Bn(n2));
      });
    })));
  };
}
var Ri = pe | he;
function zi(e2, t2, n2, r2) {
  new Bi(e2, t2, n2, r2);
}
var Bi = (_d3 = class {
  constructor(e2, t2, n2, r2) {
    __privateAdd(this, _Bi_instances);
    __publicField(this, "parent");
    __publicField(this, "is_pending", false);
    __publicField(this, "transform_error");
    __privateAdd(this, _e3);
    __privateAdd(this, _t3, D ? k : null);
    __privateAdd(this, _n3);
    __privateAdd(this, _r3);
    __privateAdd(this, _i3);
    __privateAdd(this, _a4, null);
    __privateAdd(this, _o3, null);
    __privateAdd(this, _s2, null);
    __privateAdd(this, _c3, null);
    __privateAdd(this, _l2, 0);
    __privateAdd(this, _u2, 0);
    __privateAdd(this, _d2, false);
    __privateAdd(this, _f3, /* @__PURE__ */ new Set());
    __privateAdd(this, _p2, /* @__PURE__ */ new Set());
    __privateAdd(this, _m2, null);
    __privateAdd(this, _h, Li(() => (__privateSet(this, _m2, Pn(__privateGet(this, _l2))), () => {
      __privateSet(this, _m2, null);
    })));
    var _a6, _b2;
    __privateSet(this, _e3, e2), __privateSet(this, _n3, t2), __privateSet(this, _r3, (e3) => {
      var t3 = q;
      t3.b = this, t3.f |= 128, n2(e3);
    }), this.parent = q.b, this.transform_error = (_b2 = r2 != null ? r2 : (_a6 = this.parent) == null ? void 0 : _a6.transform_error) != null ? _b2 : (e3) => e3, __privateSet(this, _i3, xr(() => {
      if (D) {
        let e3 = __privateGet(this, _t3);
        j();
        let t3 = e3.data === `[!`;
        if (e3.data.startsWith(`[?`)) {
          let t4 = JSON.parse(e3.data.slice(2));
          __privateMethod(this, _Bi_instances, __fn2).call(this, t4);
        } else t3 ? __privateMethod(this, _Bi_instances, y_fn2).call(this) : __privateMethod(this, _Bi_instances, g_fn2).call(this);
      } else __privateMethod(this, _Bi_instances, b_fn2).call(this);
    }, Ri)), D && __privateSet(this, _e3, k);
  }
  defer_effect(e2) {
    Bt(e2, __privateGet(this, _f3), __privateGet(this, _p2));
  }
  is_rendered() {
    return !this.is_pending && (!this.parent || this.parent.is_rendered());
  }
  has_pending_snippet() {
    return !!__privateGet(this, _n3).pending;
  }
  update_pending_count(e2, t2) {
    __privateMethod(this, _Bi_instances, C_fn).call(this, e2, t2), __privateSet(this, _l2, __privateGet(this, _l2) + e2), !(!__privateGet(this, _m2) || __privateGet(this, _d2)) && (__privateSet(this, _d2, true), N(() => {
      __privateSet(this, _d2, false), __privateGet(this, _m2) && Ln(__privateGet(this, _m2), __privateGet(this, _l2));
    }));
  }
  get_effect_pending() {
    return __privateGet(this, _h).call(this), Z(__privateGet(this, _m2));
  }
  error(e2) {
    if (!__privateGet(this, _n3).onerror && !__privateGet(this, _n3).failed) throw e2;
    (F == null ? void 0 : F.is_fork) ? (__privateGet(this, _a4) && F.skip_effect(__privateGet(this, _a4)), __privateGet(this, _o3) && F.skip_effect(__privateGet(this, _o3)), __privateGet(this, _s2) && F.skip_effect(__privateGet(this, _s2)), F.oncommit(() => {
      __privateMethod(this, _Bi_instances, w_fn).call(this, e2);
    })) : __privateMethod(this, _Bi_instances, w_fn).call(this, e2);
  }
}, _e3 = new WeakMap(), _t3 = new WeakMap(), _n3 = new WeakMap(), _r3 = new WeakMap(), _i3 = new WeakMap(), _a4 = new WeakMap(), _o3 = new WeakMap(), _s2 = new WeakMap(), _c3 = new WeakMap(), _l2 = new WeakMap(), _u2 = new WeakMap(), _d2 = new WeakMap(), _f3 = new WeakMap(), _p2 = new WeakMap(), _m2 = new WeakMap(), _h = new WeakMap(), _Bi_instances = new WeakSet(), g_fn2 = function() {
  try {
    __privateSet(this, _a4, H(() => __privateGet(this, _r3).call(this, __privateGet(this, _e3))));
  } catch (e2) {
    this.error(e2);
  }
}, __fn2 = function(e2) {
  let t2 = __privateGet(this, _n3).failed, { reset: n2, invoke_onerror: r2 } = __privateMethod(this, _Bi_instances, v_fn2).call(this, e2);
  N(r2), t2 && __privateSet(this, _s2, H(() => {
    t2(__privateGet(this, _e3), () => e2, () => n2);
  }));
}, v_fn2 = function(e2) {
  var t2 = false, n2 = false;
  let r2 = () => {
    if (t2) {
      He();
      return;
    }
    t2 = true, n2 && mt(), __privateGet(this, _s2) !== null && Or(__privateGet(this, _s2), () => {
      __privateSet(this, _s2, null);
    }), __privateMethod(this, _Bi_instances, S_fn).call(this, () => {
      __privateMethod(this, _Bi_instances, b_fn2).call(this);
    });
  };
  return { reset: r2, invoke_onerror: () => {
    var _a6, _b2;
    try {
      n2 = true, (_b2 = (_a6 = __privateGet(this, _n3)).onerror) == null ? void 0 : _b2.call(_a6, e2, r2), n2 = false;
    } catch (e3) {
      or(e3, __privateGet(this, _i3) && __privateGet(this, _i3).parent);
    }
  } };
}, y_fn2 = function() {
  let e2 = __privateGet(this, _n3).pending;
  e2 && (this.is_pending = true, __privateSet(this, _o3, H(() => e2(__privateGet(this, _e3)))), N(() => {
    var e3 = __privateSet(this, _c3, document.createDocumentFragment()), t2 = R(), n2 = false;
    if (e3.append(t2), __privateSet(this, _a4, __privateMethod(this, _Bi_instances, S_fn).call(this, () => {
      try {
        return H(() => __privateGet(this, _r3).call(this, t2));
      } catch (e4) {
        try {
          this.error(e4), n2 = true;
        } catch (e5) {
          or(e5, __privateGet(this, _i3).parent);
        }
        return null;
      }
    })), __privateGet(this, _a4) === null) {
      __privateSet(this, _c3, null), n2 && __privateMethod(this, _Bi_instances, x_fn2).call(this, F);
      return;
    }
    __privateGet(this, _u2) === 0 && (__privateGet(this, _e3).before(e3), __privateSet(this, _c3, null), Or(__privateGet(this, _o3), () => {
      __privateSet(this, _o3, null);
    }), __privateMethod(this, _Bi_instances, x_fn2).call(this, F));
  }));
}, b_fn2 = function() {
  try {
    if (this.is_pending = this.has_pending_snippet(), __privateSet(this, _u2, 0), __privateSet(this, _l2, 0), __privateSet(this, _a4, H(() => {
      __privateGet(this, _r3).call(this, __privateGet(this, _e3));
    })), __privateGet(this, _u2) > 0) {
      var e2 = __privateSet(this, _c3, document.createDocumentFragment());
      Mr(__privateGet(this, _a4), e2);
      let t2 = __privateGet(this, _n3).pending;
      __privateSet(this, _o3, H(() => t2(__privateGet(this, _e3))));
    } else __privateMethod(this, _Bi_instances, x_fn2).call(this, F);
  } catch (e3) {
    this.error(e3);
  }
}, x_fn2 = function(e2) {
  this.is_pending = false, e2.transfer_effects(__privateGet(this, _f3), __privateGet(this, _p2));
}, S_fn = function(e2) {
  var t2 = q, n2 = W, r2 = M;
  Lr(__privateGet(this, _i3)), K(__privateGet(this, _i3)), wt(__privateGet(this, _i3).ctx);
  try {
    return bn.ensure(), e2();
  } finally {
    Lr(t2), K(n2), wt(r2);
  }
}, C_fn = function(e2, t2) {
  var _a6;
  if (!this.has_pending_snippet()) {
    this.parent && __privateMethod(_a6 = this.parent, _Bi_instances, C_fn).call(_a6, e2, t2);
    return;
  }
  __privateSet(this, _u2, __privateGet(this, _u2) + e2), __privateGet(this, _u2) === 0 && (__privateMethod(this, _Bi_instances, x_fn2).call(this, t2), __privateGet(this, _o3) && Or(__privateGet(this, _o3), () => {
    __privateSet(this, _o3, null);
  }), __privateGet(this, _c3) && __privateSet(this, _c3, (__privateGet(this, _e3).before(__privateGet(this, _c3)), null)));
}, w_fn = function(e2) {
  __privateGet(this, _a4) && __privateSet(this, _a4, (U(__privateGet(this, _a4)), null)), __privateGet(this, _o3) && __privateSet(this, _o3, (U(__privateGet(this, _o3)), null)), __privateGet(this, _s2) && __privateSet(this, _s2, (U(__privateGet(this, _s2)), null)), D && (A(__privateGet(this, _t3)), We(), A(Ge()));
  let t2 = __privateGet(this, _n3).failed, n2 = (e3) => {
    let { reset: n3, invoke_onerror: r2 } = __privateMethod(this, _Bi_instances, v_fn2).call(this, e3);
    r2(), t2 && __privateSet(this, _s2, __privateMethod(this, _Bi_instances, S_fn).call(this, () => {
      try {
        return H(() => {
          var r3 = q;
          r3.b = this, r3.f |= 128, t2(__privateGet(this, _e3), () => e3, () => n3);
        });
      } catch (e4) {
        return or(e4, __privateGet(this, _i3).parent), null;
      }
    }));
  };
  N(() => {
    var t3;
    try {
      t3 = this.transform_error(e2);
    } catch (e3) {
      or(e3, __privateGet(this, _i3) && __privateGet(this, _i3).parent);
      return;
    }
    typeof t3 == `object` && t3 && typeof t3.then == `function` ? t3.then(n2, (e3) => or(e3, __privateGet(this, _i3) && __privateGet(this, _i3).parent)) : n2(t3);
  });
}, _d3), Vi = true;
function Hi(e2) {
  Vi = e2;
}
function Ui(e2, t2) {
  var _a6;
  var n2 = t2 == null ? `` : typeof t2 == `object` ? `${t2}` : t2;
  n2 !== ((_a6 = e2[Ae]) != null ? _a6 : e2[Ae] = e2.nodeValue) && (e2[Ae] = n2, e2.nodeValue = `${n2}`);
}
function Wi(e2, t2) {
  return qi(e2, t2);
}
function Gi(e2, t2) {
  var _a6;
  Xn(), t2.intro = (_a6 = t2.intro) != null ? _a6 : false;
  let n2 = t2.target, r2 = D, i2 = k;
  try {
    for (var a2 = z(n2); a2 && (a2.nodeType !== 8 || a2.data !== `[`); ) a2 = B(a2);
    if (!a2) throw Pe;
    O(true), A(a2);
    let r3 = qi(e2, { ...t2, anchor: a2 });
    return O(false), r3;
  } catch (r3) {
    if (r3 instanceof Error && r3.message.split(`
`).some((e3) => e3.startsWith(`https://svelte.dev/e/`))) throw r3;
    return r3 !== Pe && console.warn(`Failed to hydrate: `, r3), t2.recover === false && ct(), Xn(), tr(n2), O(false), Wi(e2, t2);
  } finally {
    O(r2), A(i2);
  }
}
var Ki = /* @__PURE__ */ new Map();
function qi(e2, { target: t2, anchor: n2, props: r2 = {}, events: i2, context: a2, intro: o2 = true, transformError: s2 }) {
  Xn();
  var c2 = void 0, l2 = hr(() => {
    var l3 = n2 != null ? n2 : t2.appendChild(R());
    zi(l3, { pending: () => {
    } }, (t3) => {
      At({});
      var n3 = M;
      if (a2 && (n3.c = a2), i2 && (r2.$$events = i2), D && $(t3, null), Vi = o2, c2 = e2(t3, r2) || Mt(), Vi = true, D && (q.nodes.end = k, k === null || k.nodeType !== 8 || k.data !== `]`)) throw Be(), Pe;
      jt();
    }, s2);
    var u2 = /* @__PURE__ */ new Set(), d2 = (e3) => {
      for (var n3 = 0; n3 < e3.length; n3++) {
        var r3 = e3[n3];
        if (!u2.has(r3)) {
          u2.add(r3);
          var i3 = fi(r3);
          for (let e4 of [t2, document]) {
            var a3 = Ki.get(e4);
            a3 === void 0 && (a3 = /* @__PURE__ */ new Map(), Ki.set(e4, a3));
            var o3 = a3.get(r3);
            o3 === void 0 ? (e4.addEventListener(r3, Ei, { passive: i3 }), a3.set(r3, 1)) : a3.set(r3, o3 + 1);
          }
        }
      }
    };
    return d2(g(gi)), _i.add(d2), () => {
      var _a6;
      for (var e3 of u2) for (let n3 of [t2, document]) {
        var r3 = Ki.get(n3), i3 = r3.get(e3);
        --i3 == 0 ? (n3.removeEventListener(e3, Ei), r3.delete(e3), r3.size === 0 && Ki.delete(n3)) : r3.set(e3, i3);
      }
      _i.delete(d2), l3 !== n2 && ((_a6 = l3.parentNode) == null ? void 0 : _a6.removeChild(l3));
    };
  });
  return Ji.set(c2, l2), c2;
}
var Ji = /* @__PURE__ */ new WeakMap();
function Yi(e2, t2) {
  let n2 = Ji.get(e2);
  return n2 ? (Ji.delete(e2), n2(t2)) : Promise.resolve();
}
var Xi = (_e5 = class {
  constructor(e2, t2 = true) {
    __publicField(this, "anchor");
    __privateAdd(this, _e4, /* @__PURE__ */ new Map());
    __privateAdd(this, _t4, /* @__PURE__ */ new Map());
    __privateAdd(this, _n4, /* @__PURE__ */ new Map());
    __privateAdd(this, _r4, /* @__PURE__ */ new Set());
    __privateAdd(this, _i4, true);
    __privateAdd(this, _a5, (e2) => {
      if (__privateGet(this, _e4).has(e2)) {
        var t2 = __privateGet(this, _e4).get(e2), n2 = __privateGet(this, _t4).get(t2);
        if (n2) Ar(n2), __privateGet(this, _r4).delete(t2);
        else {
          var r2 = __privateGet(this, _n4).get(t2);
          r2 && (Ar(r2.effect), __privateGet(this, _t4).set(t2, r2.effect), __privateGet(this, _n4).delete(t2), r2.fragment.lastChild.remove(), this.anchor.before(r2.fragment), n2 = r2.effect);
        }
        for (let [t3, n3] of __privateGet(this, _e4)) {
          if (__privateGet(this, _e4).delete(t3), t3 === e2) break;
          let r3 = __privateGet(this, _n4).get(n3);
          r3 && (U(r3.effect), __privateGet(this, _n4).delete(n3));
        }
        for (let [e3, r3] of __privateGet(this, _t4)) {
          if (e3 === t2 || __privateGet(this, _r4).has(e3)) continue;
          let i2 = () => {
            if (Array.from(__privateGet(this, _e4).values()).includes(e3)) {
              var t3 = document.createDocumentFragment();
              Mr(r3, t3), t3.append(R()), __privateGet(this, _n4).set(e3, { effect: r3, fragment: t3 });
            } else U(r3);
            __privateGet(this, _r4).delete(e3), __privateGet(this, _t4).delete(e3);
          };
          __privateGet(this, _i4) || !n2 ? (__privateGet(this, _r4).add(e3), Or(r3, i2, false)) : i2();
        }
      }
    });
    __privateAdd(this, _o4, (e2) => {
      __privateGet(this, _e4).delete(e2);
      let t2 = Array.from(__privateGet(this, _e4).values());
      for (let [e3, n2] of __privateGet(this, _n4)) t2.includes(e3) || (U(n2.effect), __privateGet(this, _n4).delete(e3));
    });
    this.anchor = e2, __privateSet(this, _i4, t2);
  }
  ensure(e2, t2) {
    var n2 = F, r2 = nr();
    if (t2 && !__privateGet(this, _t4).has(e2) && !__privateGet(this, _n4).has(e2)) {
      if (r2) {
        var i2 = document.createDocumentFragment(), a2 = R();
        i2.append(a2), __privateGet(this, _n4).set(e2, { effect: H(() => t2(a2)), fragment: i2 });
      } else __privateGet(this, _t4).set(e2, H(() => t2(this.anchor)));
    }
    if (__privateGet(this, _e4).set(n2, e2), r2) {
      for (let [t3, r3] of __privateGet(this, _t4)) t3 === e2 ? n2.unskip_effect(r3) : n2.skip_effect(r3);
      for (let [t3, r3] of __privateGet(this, _n4)) t3 === e2 ? n2.unskip_effect(r3.effect) : n2.skip_effect(r3.effect);
      n2.oncommit(__privateGet(this, _a5)), n2.ondiscard(__privateGet(this, _o4));
    } else D && (this.anchor = k), __privateGet(this, _a5).call(this, n2);
  }
}, _e4 = new WeakMap(), _t4 = new WeakMap(), _n4 = new WeakMap(), _r4 = new WeakMap(), _i4 = new WeakMap(), _a5 = new WeakMap(), _o4 = new WeakMap(), _e5), Zi = 0, Qi = 1, $i = 2;
function ea(e2, t2, n2, r2, i2) {
  D && j();
  var a2 = Nt(), o2 = E, s2 = a2 ? Pn(o2) : In(o2, false, false), c2 = a2 ? Pn(o2) : In(o2, false, false), l2 = new Xi(e2);
  xr(() => {
    var a3 = F, o3 = t2(), u2 = false;
    let d2 = D && ne(o3) === (e2.data === `[!`);
    if (d2 && (A(Ge()), O(false)), ne(o3)) {
      var f2 = Zt(), p2 = false;
      let e3 = (e4) => {
        if (!u2) {
          p2 = true, f2(false), F === a3 && a3.deactivate(), bn.ensure();
          try {
            e4();
          } finally {
            Qt(false), mn || xn();
          }
        }
      };
      o3.then((t3) => {
        e3(() => {
          Ln(s2, t3), l2.ensure(Qi, r2 && ((e4) => r2(e4, s2)));
        });
      }, (t3) => {
        e3(() => {
          if (Ln(c2, t3), l2.ensure($i, i2 && ((e4) => i2(e4, c2))), !i2) throw c2.v;
        });
      }), D ? l2.ensure(Zi, n2) : N(() => {
        p2 || e3(() => {
          l2.ensure(Zi, n2);
        });
      });
    } else Ln(s2, o3), l2.ensure(Qi, r2 && ((e3) => r2(e3, s2)));
    return d2 && O(true), () => {
      u2 = true;
    };
  });
}
function ta(e2, t2, n2 = false) {
  var r2;
  D && (r2 = k, j());
  var i2 = new Xi(e2), a2 = n2 ? pe : 0;
  function o2(e3, t3) {
    if (D) {
      var n3 = Ke(r2);
      if (e3 !== parseInt(n3.substring(1))) {
        var a3 = Ge();
        A(a3), i2.anchor = a3, O(false), i2.ensure(e3, t3), O(true);
        return;
      }
    }
    i2.ensure(e3, t3);
  }
  xr(() => {
    var e3 = false;
    t2((t3, n3 = 0) => {
      e3 = true, o2(n3, t3);
    }), e3 || o2(-1, null);
  }, a2);
}
var na = Symbol(`NaN`);
function ra(e2, t2, n2) {
  D && j();
  var r2 = new Xi(e2), i2 = !Nt();
  xr(() => {
    var e3 = t2();
    e3 !== e3 && (e3 = na), i2 && typeof e3 == `object` && e3 && (e3 = {}), r2.ensure(e3, n2);
  });
}
function ia(e2, t2) {
  return t2;
}
function aa(e2, t2, n2) {
  var _a6;
  for (var r2 = [], i2 = t2.length, a2, o2 = t2.length, s2 = 0; s2 < i2; s2++) {
    let n3 = t2[s2];
    Or(n3, () => {
      if (a2) {
        if (a2.pending.delete(n3), a2.done.add(n3), a2.pending.size === 0) {
          var t3 = e2.outrogroups;
          oa(e2, g(a2.done)), t3.delete(a2), t3.size === 0 && (e2.outrogroups = null);
        }
      } else --o2;
    }, false);
  }
  if (o2 === 0) {
    var c2 = r2.length === 0 && n2 !== null && e2.pending.size === 0;
    if (c2) {
      var l2 = n2, u2 = l2.parentNode;
      tr(u2), u2.append(l2), e2.items.clear();
    }
    oa(e2, t2, !c2);
  } else a2 = { pending: new Set(t2), done: /* @__PURE__ */ new Set() }, ((_a6 = e2.outrogroups) != null ? _a6 : e2.outrogroups = /* @__PURE__ */ new Set()).add(a2);
}
function oa(e2, t2, n2 = true) {
  var r2;
  if (e2.pending.size > 0) {
    r2 = /* @__PURE__ */ new Set();
    for (let t3 of e2.pending.values()) for (let n3 of t3) r2.add(e2.items.get(n3).e);
  }
  for (var i2 = 0; i2 < t2.length; i2++) {
    var a2 = t2[i2];
    (r2 == null ? void 0 : r2.has(a2)) ? (a2.f |= _e, Mr(a2, document.createDocumentFragment())) : U(t2[i2], n2);
  }
}
var sa;
function ca(e2, t2, n2, r2, i2, a2 = null) {
  var o2 = e2, s2 = /* @__PURE__ */ new Map();
  if (t2 & 4) {
    var c2 = e2;
    o2 = D ? A(z(c2)) : c2.appendChild(R());
  }
  D && j();
  var l2 = null, u2 = an(() => {
    var e3 = n2();
    return p(e3) ? e3 : e3 == null ? [] : g(e3);
  }), d2, f2 = /* @__PURE__ */ new Map(), m2 = true;
  function h2(e3) {
    v2.effect.f & 16384 || (v2.pending.delete(e3), v2.fallback = l2, ua(v2, d2, o2, t2, r2), l2 !== null && (d2.length === 0 ? l2.f & 33554432 ? (l2.f ^= _e, fa(l2, null, o2)) : Ar(l2) : Or(l2, () => {
      l2 = null;
    })));
  }
  function _2(e3) {
    v2.pending.delete(e3);
  }
  var v2 = { effect: xr(() => {
    d2 = Z(u2);
    var e3 = d2.length;
    let c3 = false;
    D && Ke(o2) === `[!` != (e3 === 0) && (o2 = Ge(), A(o2), O(false), c3 = true);
    for (var p2 = /* @__PURE__ */ new Set(), g2 = F, v3 = nr(), y2 = 0; y2 < e3; y2 += 1) {
      D && k.nodeType === 8 && k.data === `]` && (o2 = k, c3 = true, O(false));
      var b2 = d2[y2], x2 = r2(b2, y2), S2 = m2 ? null : s2.get(x2);
      S2 ? (S2.v && Ln(S2.v, b2), S2.i && Ln(S2.i, y2), v3 && g2.unskip_effect(S2.e)) : (S2 = da(s2, m2 ? o2 : sa != null ? sa : sa = R(), b2, x2, y2, i2, t2, n2), m2 || (S2.e.f |= _e), s2.set(x2, S2)), p2.add(x2);
    }
    if (e3 === 0 && a2 && !l2 && (m2 ? l2 = H(() => a2(o2)) : (l2 = H(() => a2(sa != null ? sa : sa = R())), l2.f |= _e)), e3 > p2.size && et(``, ``, ``), D && e3 > 0 && A(Ge()), !m2) {
      if (f2.set(g2, p2), v3) {
        for (let [e4, t3] of s2) p2.has(e4) || g2.skip_effect(t3.e);
        g2.oncommit(h2), g2.ondiscard(_2);
      } else h2(g2);
    }
    c3 && O(true), Z(u2);
  }), flags: t2, items: s2, pending: f2, outrogroups: null, fallback: l2 };
  m2 = false, D && (o2 = k);
}
function la(e2) {
  for (; e2 !== null && !(e2.f & 32); ) e2 = e2.next;
  return e2;
}
function ua(e2, t2, n2, r2, i2) {
  var _a6, _b2, _c4, _d4, _e8, _f4, _g2, _h2, _i5;
  var a2 = !!(r2 & 8), o2 = t2.length, s2 = e2.items, c2 = la(e2.effect.first), l2, u2 = null, d2, f2 = [], p2 = [], m2, h2, _2, v2;
  if (a2) for (v2 = 0; v2 < o2; v2 += 1) m2 = t2[v2], h2 = i2(m2, v2), _2 = s2.get(h2).e, _2.f & 33554432 || ((_b2 = (_a6 = _2.nodes) == null ? void 0 : _a6.a) == null ? void 0 : _b2.measure(), (d2 != null ? d2 : d2 = /* @__PURE__ */ new Set()).add(_2));
  for (v2 = 0; v2 < o2; v2 += 1) {
    if (m2 = t2[v2], h2 = i2(m2, v2), _2 = s2.get(h2).e, e2.outrogroups !== null) for (let t3 of e2.outrogroups) t3.pending.delete(_2), t3.done.delete(_2);
    if (_2.f & 8192 && (Ar(_2), a2 && ((_d4 = (_c4 = _2.nodes) == null ? void 0 : _c4.a) == null ? void 0 : _d4.unfix(), (d2 != null ? d2 : d2 = /* @__PURE__ */ new Set()).delete(_2))), _2.f & 33554432) {
      if (_2.f ^= _e, _2 === c2) fa(_2, null, n2);
      else {
        var y2 = u2 ? u2.next : c2;
        _2 === e2.effect.last && (e2.effect.last = _2.prev), _2.prev && (_2.prev.next = _2.next), _2.next && (_2.next.prev = _2.prev), pa(e2, u2, _2), pa(e2, _2, y2), fa(_2, y2, n2), u2 = _2, f2 = [], p2 = [], c2 = la(u2.next);
        continue;
      }
    }
    if (_2 !== c2) {
      if (l2 !== void 0 && l2.has(_2)) {
        if (f2.length < p2.length) {
          var b2 = p2[0], x2;
          u2 = b2.prev;
          var S2 = f2[0], ee2 = f2[f2.length - 1];
          for (x2 = 0; x2 < f2.length; x2 += 1) fa(f2[x2], b2, n2);
          for (x2 = 0; x2 < p2.length; x2 += 1) l2.delete(p2[x2]);
          pa(e2, S2.prev, ee2.next), pa(e2, u2, S2), pa(e2, ee2, b2), c2 = b2, u2 = ee2, --v2, f2 = [], p2 = [];
        } else l2.delete(_2), fa(_2, c2, n2), pa(e2, _2.prev, _2.next), pa(e2, _2, u2 === null ? e2.effect.first : u2.next), pa(e2, u2, _2), u2 = _2;
        continue;
      }
      for (f2 = [], p2 = []; c2 !== null && c2 !== _2; ) (l2 != null ? l2 : l2 = /* @__PURE__ */ new Set()).add(c2), p2.push(c2), c2 = la(c2.next);
      if (c2 === null) continue;
    }
    _2.f & 33554432 || f2.push(_2), u2 = _2, c2 = la(_2.next);
  }
  if (e2.outrogroups !== null) {
    for (let t3 of e2.outrogroups) t3.pending.size === 0 && (oa(e2, g(t3.done)), (_e8 = e2.outrogroups) == null ? void 0 : _e8.delete(t3));
    e2.outrogroups.size === 0 && (e2.outrogroups = null);
  }
  if (c2 !== null || l2 !== void 0) {
    var te2 = [];
    if (l2 !== void 0) for (_2 of l2) _2.f & 8192 || te2.push(_2);
    for (; c2 !== null; ) !(c2.f & 8192) && c2 !== e2.fallback && te2.push(c2), c2 = la(c2.next);
    var C2 = te2.length;
    if (C2 > 0) {
      var ne2 = r2 & 4 && o2 === 0 ? n2 : null;
      if (a2) {
        for (v2 = 0; v2 < C2; v2 += 1) (_g2 = (_f4 = te2[v2].nodes) == null ? void 0 : _f4.a) == null ? void 0 : _g2.measure();
        for (v2 = 0; v2 < C2; v2 += 1) (_i5 = (_h2 = te2[v2].nodes) == null ? void 0 : _h2.a) == null ? void 0 : _i5.fix();
      }
      aa(e2, te2, ne2);
    }
  }
  a2 && N(() => {
    var _a7, _b3;
    if (d2 !== void 0) for (_2 of d2) (_b3 = (_a7 = _2.nodes) == null ? void 0 : _a7.a) == null ? void 0 : _b3.apply();
  });
}
function da(e2, t2, n2, r2, i2, a2, o2, s2) {
  var c2 = o2 & 1 ? o2 & 16 ? Pn(n2) : In(n2, false, false) : null, l2 = o2 & 2 ? Pn(i2) : null;
  return { v: c2, i: l2, e: H(() => (a2(t2, c2 != null ? c2 : n2, l2 != null ? l2 : i2, s2), () => {
    e2.delete(r2);
  })) };
}
function fa(e2, t2, n2) {
  if (e2.nodes) for (var r2 = e2.nodes.start, i2 = e2.nodes.end, a2 = t2 && !(t2.f & 33554432) ? t2.nodes.start : n2; r2 !== null; ) {
    var o2 = B(r2);
    if (a2.before(r2), r2 === i2) return;
    r2 = o2;
  }
}
function pa(e2, t2, n2) {
  t2 === null ? e2.effect.first = n2 : t2.next = n2, n2 === null ? e2.effect.last = t2 : n2.prev = t2;
}
function ma(e2, t2, n2 = false, r2 = false, i2 = false, a2 = false) {
  var o2 = e2, s2 = ``;
  if (n2) {
    var c2 = e2;
    D && (o2 = A(z(c2)));
  }
  yr(() => {
    var _a6;
    var e3 = q;
    if (s2 === (s2 = (_a6 = t2()) != null ? _a6 : ``)) {
      D && j();
      return;
    }
    if (n2 && !D) {
      e3.nodes = null, c2.innerHTML = s2, s2 !== `` && $(z(c2), c2.lastChild);
      return;
    }
    if (e3.nodes !== null && (Er(e3.nodes.start, e3.nodes.end), e3.nodes = null), s2 !== ``) {
      if (D) {
        for (var a3 = k.data, l2 = j(), u2 = l2; l2 !== null && (l2.nodeType !== 8 || l2.data !== ``); ) u2 = l2, l2 = B(l2);
        if (l2 === null) throw Be(), Pe;
        $(k, u2), o2 = A(l2);
        return;
      }
      var d2 = rr(r2 ? `svg` : i2 ? `math` : `template`, r2 ? Ie : i2 ? Le : void 0);
      d2.innerHTML = s2;
      var f2 = r2 || i2 ? d2 : d2.content;
      if ($(z(f2), f2.lastChild), r2 || i2) for (; z(f2); ) o2.before(z(f2));
      else o2.before(f2);
    }
  });
}
function ha(e2, t2, ...n2) {
  var r2 = new Xi(e2);
  xr(() => {
    var _a6;
    let e3 = (_a6 = t2()) != null ? _a6 : null;
    r2.ensure(e3, e3 && ((t3) => e3(t3, ...n2)));
  }, pe);
}
function ga(e2) {
  return (t2, ...n2) => {
    var _a6;
    var r2 = e2(...n2), i2;
    D ? (i2 = k, j()) : (i2 = z(ki(r2.render().trim())), t2.before(i2));
    let a2 = (_a6 = r2.setup) == null ? void 0 : _a6.call(r2, i2);
    $(i2, i2), typeof a2 == `function` && ur(a2);
  };
}
function _a(e2, t2, n2) {
  var r2;
  D && (r2 = k, j());
  var i2 = new Xi(e2);
  xr(() => {
    var _a6;
    var e3 = (_a6 = t2()) != null ? _a6 : null;
    if (D && Ke(r2) === `[` != (e3 !== null)) {
      var a2 = Ge();
      A(a2), i2.anchor = a2, O(false), i2.ensure(e3, e3 && ((t3) => n2(t3, e3))), O(true);
      return;
    }
    i2.ensure(e3, e3 && ((t3) => n2(t3, e3)));
  }, pe);
}
var va = () => performance.now(), ya = { tick: (e2) => requestAnimationFrame(e2), now: () => va(), tasks: /* @__PURE__ */ new Set() };
function ba() {
  let e2 = ya.now();
  ya.tasks.forEach((t2) => {
    t2.c(e2) || (ya.tasks.delete(t2), t2.f());
  }), ya.tasks.size !== 0 && ya.tick(ba);
}
function xa(e2) {
  let t2;
  return ya.tasks.size === 0 && ya.tick(ba), { promise: new Promise((n2) => {
    ya.tasks.add(t2 = { c: e2, f: n2 });
  }), abort() {
    ya.tasks.delete(t2);
  } };
}
function Sa(e2, t2) {
  Jt(() => {
    e2.dispatchEvent(new CustomEvent(t2));
  });
}
function Ca(e2) {
  if (e2 === `float`) return `cssFloat`;
  if (e2 === `offset`) return `cssOffset`;
  if (e2.startsWith(`--`)) return e2;
  let t2 = e2.split(`-`);
  return t2.length === 1 ? t2[0] : t2[0] + t2.slice(1).map((e3) => e3[0].toUpperCase() + e3.slice(1)).join(``);
}
function wa(e2) {
  let t2 = {}, n2 = e2.split(`;`);
  for (let e3 of n2) {
    let [n3, r2] = e3.split(`:`);
    if (!n3 || r2 === void 0) break;
    let i2 = Ca(n3.trim());
    t2[i2] = r2.trim();
  }
  return t2;
}
var Ta = (e2) => e2, Ea = null;
function Da(e2) {
  Ea = e2;
}
function Oa(e2, t2, n2) {
  var _a6;
  var r2 = (Ea != null ? Ea : q).nodes, i2, a2, o2, s2 = null;
  (_a6 = r2.a) != null ? _a6 : r2.a = { element: e2, measure() {
    i2 = this.element.getBoundingClientRect();
  }, apply() {
    if (o2 == null ? void 0 : o2.abort(), a2 = this.element.getBoundingClientRect(), i2.left !== a2.left || i2.right !== a2.right || i2.top !== a2.top || i2.bottom !== a2.bottom) {
      let e3 = t2()(this.element, { from: i2, to: a2 }, n2 == null ? void 0 : n2());
      o2 = Aa(this.element, e3, void 0, 1, () => {
      }, () => {
        o2 == null ? void 0 : o2.abort(), o2 = void 0;
      });
    }
  }, fix() {
    if (!e2.getAnimations().length) {
      var { position: t3, width: n3, height: r3 } = getComputedStyle(e2);
      if (t3 !== `absolute` && t3 !== `fixed`) {
        var a3 = e2.style;
        s2 = { position: a3.position, width: a3.width, height: a3.height, transform: a3.transform }, a3.position = `absolute`, a3.width = n3, a3.height = r3;
        var o3 = e2.getBoundingClientRect();
        if (i2.left !== o3.left || i2.top !== o3.top) {
          var c2 = `translate(${i2.left - o3.left}px, ${i2.top - o3.top}px)`;
          a3.transform = a3.transform ? `${a3.transform} ${c2}` : c2;
        }
      }
    }
  }, unfix() {
    if (s2) {
      var t3 = e2.style;
      t3.position = s2.position, t3.width = s2.width, t3.height = s2.height, t3.transform = s2.transform;
    }
  } }, r2.a.element = e2;
}
function ka(e2, t2, n2, r2) {
  var _a6, _b2;
  var i2 = !!(e2 & 1), a2 = !!(e2 & 2), o2 = i2 && a2, s2 = !!(e2 & 4), c2 = o2 ? `both` : i2 ? `in` : `out`, l2, u2 = t2.inert, d2 = t2.style.overflow, f2, p2;
  function m2() {
    return Jt(() => {
      var _a7;
      return l2 != null ? l2 : l2 = n2()(t2, (_a7 = r2 == null ? void 0 : r2()) != null ? _a7 : {}, { direction: c2 });
    });
  }
  var h2 = { is_global: s2, in() {
    var _a7;
    if (t2.inert = u2, !i2) {
      p2 == null ? void 0 : p2.abort(), (_a7 = p2 == null ? void 0 : p2.reset) == null ? void 0 : _a7.call(p2);
      return;
    }
    a2 || (f2 == null ? void 0 : f2.abort()), f2 = Aa(t2, m2(), p2, 1, () => {
      Sa(t2, `introstart`);
    }, () => {
      Sa(t2, `introend`), f2 == null ? void 0 : f2.abort(), f2 = l2 = void 0, t2.style.overflow = d2;
    });
  }, out(e3) {
    if (!a2) {
      e3 == null ? void 0 : e3(), l2 = void 0;
      return;
    }
    t2.inert = true, p2 = Aa(t2, m2(), f2, 0, () => {
      Sa(t2, `outrostart`);
    }, () => {
      Sa(t2, `outroend`), e3 == null ? void 0 : e3();
    });
  }, stop: () => {
    f2 == null ? void 0 : f2.abort(), p2 == null ? void 0 : p2.abort();
  } }, g2 = q;
  if (((_b2 = (_a6 = g2.nodes).t) != null ? _b2 : _a6.t = []).push(h2), i2 && Vi) {
    var _2 = s2;
    if (!_2) {
      for (var v2 = g2.parent; v2 && v2.f & 65536; ) for (; (v2 = v2.parent) && !(v2.f & 16); ) ;
      _2 = !v2 || !!(v2.f & 32768);
    }
    _2 && gr(() => {
      Q(() => h2.in());
    });
  }
}
function Aa(e2, t2, n2, r2, i2, a2) {
  var o2 = r2 === 1, s2 = false;
  if (te(t2)) {
    var c2;
    return N(() => {
      s2 || (c2 = Aa(e2, t2({ direction: o2 ? `in` : `out` }), n2, r2, i2, a2));
    }), { abort: () => {
      s2 = true, c2 == null ? void 0 : c2.abort();
    }, deactivate: () => c2.deactivate(), reset: () => c2.reset(), t: () => c2.t() };
  }
  if (n2 == null ? void 0 : n2.deactivate(), !(t2 == null ? void 0 : t2.duration) && !(t2 == null ? void 0 : t2.delay)) return i2(), a2(), { abort: C, deactivate: C, reset: C, t: () => r2 };
  let { delay: l2 = 0, css: u2, tick: d2, easing: f2 = Ta } = t2;
  var p2, m2 = () => 1 - r2;
  return N(() => {
    if (!s2) {
      var c3 = [];
      if (o2 && n2 === void 0 && (d2 && d2(0, 1), u2)) {
        var h2 = wa(u2(0, 1));
        c3.push(h2, h2);
      }
      p2 = e2.animate(c3, { duration: l2, fill: `forwards` }), p2.onfinish = () => {
        var _a6;
        p2.cancel(), i2();
        var o3 = (_a6 = n2 == null ? void 0 : n2.t()) != null ? _a6 : 1 - r2;
        n2 == null ? void 0 : n2.abort();
        var s3 = r2 - o3, c4 = t2.duration * Math.abs(s3), l3 = [];
        if (c4 > 0) {
          var h3 = false;
          if (u2) for (var g2 = Math.ceil(c4 / (1e3 / 60)), _2 = 0; _2 <= g2; _2 += 1) {
            var v2 = o3 + s3 * f2(_2 / g2), y2 = wa(u2(v2, 1 - v2));
            l3.push(y2), h3 || (h3 = y2.overflow === `hidden`);
          }
          h3 && (e2.style.overflow = `hidden`), m2 = () => {
            var e3 = p2.currentTime;
            return o3 + s3 * f2(e3 / c4);
          }, d2 && xa(() => {
            if (p2.playState !== `running`) return false;
            var e3 = m2();
            return d2(e3, 1 - e3), true;
          });
        }
        p2 = e2.animate(l3, { duration: c4, fill: `forwards` }), p2.onfinish = () => {
          m2 = () => r2, d2 == null ? void 0 : d2(r2, 1 - r2), a2();
        };
      };
    }
  }), { abort: () => {
    s2 = true, p2 && (p2.cancel(), p2.effect = null, p2.onfinish = C);
  }, deactivate: () => {
    a2 = C;
  }, reset: () => {
    r2 === 0 && (d2 == null ? void 0 : d2(1, 0));
  }, t: () => m2() };
}
function ja(e2, t2, n2, r2, i2, a2) {
  let o2 = D;
  D && j();
  var s2 = null;
  D && k.nodeType === 1 && (s2 = k, j());
  var c2 = D ? k : e2, l2 = q, u2 = new Xi(c2, false);
  xr(() => {
    let e3 = t2() || null;
    var a3 = i2 ? i2() : n2 || e3 === `svg` ? Ie : void 0;
    if (e3 === null) {
      u2.ensure(null, null), Hi(true);
      return;
    }
    return u2.ensure(e3, (t3) => {
      if (e3) {
        if (s2 = D ? s2 : rr(e3, a3), $(s2, s2), r2) {
          var n3 = null;
          D && mi(e3) && s2.append(n3 = document.createComment(``));
          var i3 = D ? z(s2) : s2.appendChild(R());
          D && (i3 === null ? O(false) : A(i3)), Da(l2), r2(s2, i3), n3 == null ? void 0 : n3.remove(), Da(null);
        }
        q.nodes.end = s2, t3.before(s2);
      }
      D && A(t3);
    }), Hi(true), () => {
      e3 && Hi(false);
    };
  }, pe), ur(() => {
    Hi(true);
  }), o2 && (O(true), A(c2));
}
function Ma(e2, t2) {
  let n2 = null, r2 = D;
  var i2;
  if (D) {
    n2 = k;
    for (var a2 = z(document.head); a2 !== null && (a2.nodeType !== 8 || a2.data !== e2); ) a2 = B(a2);
    if (a2 === null) O(false);
    else {
      var o2 = B(a2);
      a2.remove(), A(o2);
    }
  }
  D || (i2 = document.head.appendChild(R()));
  try {
    xr(() => {
      var e3 = H(() => t2(i2));
      e3.f |= me, D || (e3.nodes === null ? e3.nodes = { start: i2, end: i2, a: null, t: null } : e3.nodes.end = i2);
    });
  } finally {
    r2 && (O(true), A(n2));
  }
}
function Na(e2, t2, n2) {
  gr(() => {
    var r2 = Q(() => t2(e2, n2 == null ? void 0 : n2()) || {});
    if (n2 && (r2 == null ? void 0 : r2.update)) {
      var i2 = false, a2 = {};
      vr(() => {
        var e3 = n2();
        ri(e3), i2 && Je(a2, e3) && (a2 = e3, r2.update(e3));
      }), i2 = true;
    }
    if (r2 == null ? void 0 : r2.destroy) return () => r2.destroy();
  });
}
function Pa(e2, t2) {
  var n2 = void 0, r2;
  Sr(() => {
    n2 !== (n2 = t2()) && (r2 && (r2 = (U(r2), null)), n2 && (r2 = H(() => {
      gr(() => n2(e2));
    })));
  });
}
function Fa(e2) {
  var t2, n2, r2 = ``;
  if (typeof e2 == `string` || typeof e2 == `number`) r2 += e2;
  else if (typeof e2 == `object`) {
    if (Array.isArray(e2)) {
      var i2 = e2.length;
      for (t2 = 0; t2 < i2; t2++) e2[t2] && (n2 = Fa(e2[t2])) && (r2 && (r2 += ` `), r2 += n2);
    } else for (n2 in e2) e2[n2] && (r2 && (r2 += ` `), r2 += n2);
  }
  return r2;
}
function Ia() {
  for (var e2, t2, n2 = 0, r2 = ``, i2 = arguments.length; n2 < i2; n2++) (e2 = arguments[n2]) && (t2 = Fa(e2)) && (r2 && (r2 += ` `), r2 += t2);
  return r2;
}
function La(e2) {
  return typeof e2 == `object` ? Ia(e2) : e2 != null ? e2 : ``;
}
var Ra = [...` 	
\r\f\xA0\v\uFEFF`];
function za(e2, t2, n2) {
  var r2 = e2 == null ? `` : `` + e2;
  if (t2 && (r2 = r2 ? r2 + ` ` + t2 : t2), n2) {
    for (var i2 of Object.keys(n2)) if (n2[i2]) r2 = r2 ? r2 + ` ` + i2 : i2;
    else if (r2.length) for (var a2 = i2.length, o2 = 0; (o2 = r2.indexOf(i2, o2)) >= 0; ) {
      var s2 = o2 + a2;
      (o2 === 0 || Ra.includes(r2[o2 - 1])) && (s2 === r2.length || Ra.includes(r2[s2])) ? r2 = (o2 === 0 ? `` : r2.substring(0, o2)) + r2.substring(s2 + 1) : o2 = s2;
    }
  }
  return r2 === `` ? null : r2;
}
function Ba(e2, t2 = false) {
  var n2 = t2 ? ` !important;` : `;`, r2 = ``;
  for (var i2 of Object.keys(e2)) {
    var a2 = e2[i2];
    a2 != null && a2 !== `` && (r2 += ` ` + i2 + `: ` + a2 + n2);
  }
  return r2;
}
function Va(e2) {
  return e2[0] !== `-` || e2[1] !== `-` ? e2.toLowerCase() : e2;
}
function Ha(e2, t2) {
  if (t2) {
    var n2 = ``, r2, i2;
    if (Array.isArray(t2) ? (r2 = t2[0], i2 = t2[1]) : r2 = t2, e2) {
      e2 = String(e2).replaceAll(/\/\*.*?\*\//g, ``).trim();
      var a2 = false, o2 = 0, s2 = false, c2 = [];
      r2 && c2.push(...Object.keys(r2).map(Va)), i2 && c2.push(...Object.keys(i2).map(Va));
      var l2 = 0, u2 = -1;
      let t3 = e2.length;
      for (var d2 = 0; d2 < t3; d2++) {
        var f2 = e2[d2];
        if (s2 ? f2 === `/` && e2[d2 - 1] === `*` && (s2 = false) : a2 ? a2 === f2 && (a2 = false) : f2 === `/` && e2[d2 + 1] === `*` ? s2 = true : f2 === `"` || f2 === `'` ? a2 = f2 : f2 === `(` ? o2++ : f2 === `)` && o2--, !s2 && a2 === false && o2 === 0) {
          if (f2 === `:` && u2 === -1) u2 = d2;
          else if (f2 === `;` || d2 === t3 - 1) {
            if (u2 !== -1) {
              var p2 = Va(e2.substring(l2, u2).trim());
              if (!c2.includes(p2)) {
                f2 !== `;` && d2++;
                var m2 = e2.substring(l2, d2).trim();
                n2 += ` ` + m2 + `;`;
              }
            }
            l2 = d2 + 1, u2 = -1;
          }
        }
      }
    }
    return r2 && (n2 += Ba(r2)), i2 && (n2 += Ba(i2, true)), n2 = n2.trim(), n2 === `` ? null : n2;
  }
  return e2 == null ? null : String(e2);
}
function Ua(e2, t2, n2, r2, i2, a2) {
  var o2 = e2[Oe];
  if (D || o2 !== n2 || o2 === void 0) {
    var s2 = za(n2, r2, a2);
    (!D || s2 !== e2.getAttribute(`class`)) && (s2 == null ? e2.removeAttribute(`class`) : t2 ? e2.className = s2 : e2.setAttribute(`class`, s2)), e2[Oe] = n2;
  } else if (a2 && i2 !== a2) for (var c2 in a2) {
    var l2 = !!a2[c2];
    (i2 == null || l2 !== !!i2[c2]) && e2.classList.toggle(c2, l2);
  }
  return a2;
}
function Wa(e2, t2 = {}, n2, r2) {
  for (var i2 in n2) {
    var a2 = n2[i2];
    t2[i2] !== a2 && (n2[i2] == null ? e2.style.removeProperty(i2) : e2.style.setProperty(i2, a2, r2));
  }
}
function Ga(e2, t2, n2, r2) {
  var i2 = e2[ke];
  if (D || i2 !== t2) {
    var a2 = Ha(t2, r2);
    (!D || a2 !== e2.getAttribute(`style`)) && (a2 == null ? e2.removeAttribute(`style`) : e2.style.cssText = a2), e2[ke] = t2;
  } else r2 && (Array.isArray(r2) ? (Wa(e2, n2 == null ? void 0 : n2[0], r2[0]), Wa(e2, n2 == null ? void 0 : n2[1], r2[1], `important`)) : Wa(e2, n2, r2));
  return r2;
}
function Ka(e2, t2) {
  t2 ? e2.hasAttribute(`selected`) || e2.setAttribute(`selected`, ``) : e2.removeAttribute(`selected`);
}
function qa(e2, t2) {
  var n2 = !(`__defaultValue` in e2);
  (n2 || e2.__defaultValue !== t2) && (e2.__defaultValue = t2, Ja(e2, !n2 || `__value` in e2));
}
function Ja(e2, t2) {
  var n2 = e2.__defaultValue, r2 = e2.multiple, i2 = r2 ? n2 != null ? n2 : [] : null;
  if (!r2 || p(i2)) {
    var a2 = e2.selectedIndex, o2 = t2 && r2 ? new Set(e2.selectedOptions) : null;
    for (var s2 of e2.options) {
      var c2 = Za(s2);
      Ka(s2, r2 ? i2.includes(c2) : Wn(c2, n2));
    }
    if (t2) {
      if (o2 !== null) for (s2 of e2.options) {
        var l2 = o2.has(s2);
        s2.selected !== l2 && (s2.selected = l2);
      }
      else e2.selectedIndex !== a2 && (e2.selectedIndex = a2);
    }
  }
}
function Ya(e2, t2, n2 = false) {
  if (e2.multiple) {
    if (t2 == null) return;
    if (!p(t2)) return Ve();
    for (var r2 of e2.options) r2.selected = t2.includes(Za(r2));
    return;
  }
  for (r2 of e2.options) if (Wn(Za(r2), t2)) {
    r2.selected = true;
    return;
  }
  (!n2 || t2 !== void 0) && (e2.selectedIndex = -1);
}
function Xa(e2) {
  var t2 = new MutationObserver((t3) => {
    t3.every(Qa) || (`__defaultValue` in e2 && Ja(e2, false), `__value` in e2 && Ya(e2, e2.__value));
  });
  t2.observe(e2, { childList: true, subtree: true, attributes: true, attributeFilter: [`value`] }), ur(() => {
    t2.disconnect();
  });
}
function Za(e2) {
  return `__value` in e2 ? e2.__value : e2.value;
}
function Qa(e2) {
  if (e2.target.closest(`selectedcontent`) !== null) return true;
  if (e2.type === `childList`) {
    var t2 = [...e2.addedNodes, ...e2.removedNodes];
    return t2.length > 0 && t2.every((e3) => e3.nodeName === `SELECTEDCONTENT`);
  }
  return false;
}
var $a = Symbol(`class`), eo = Symbol(`style`), to = Symbol(`is custom element`), no = Symbol(`is html`), ro = Ne ? `link` : `LINK`, io = Ne ? `input` : `INPUT`, ao = Ne ? `option` : `OPTION`, oo = Ne ? `select` : `SELECT`, so = Ne ? `progress` : `PROGRESS`;
function co(e2) {
  if (D) {
    var t2 = false, n2 = () => {
      if (!t2) {
        if (t2 = true, e2.hasAttribute(`value`)) {
          var n3 = e2.value;
          fo(e2, `value`, null), e2.value = n3;
        }
        if (e2.hasAttribute(`checked`)) {
          var r2 = e2.checked;
          fo(e2, `checked`, null), e2.checked = r2;
        }
      }
    };
    e2[je] = n2, N(n2), qt();
  }
}
function lo(e2, t2) {
  var n2 = ho(e2);
  n2.value !== (n2.value = t2 != null ? t2 : void 0) && (e2.value !== t2 || t2 === 0 && e2.nodeName === so) && (e2.value = t2 != null ? t2 : ``);
}
function uo(e2, t2) {
  var n2 = ho(e2);
  n2.checked !== (n2.checked = t2 != null ? t2 : void 0) && (e2.checked = t2);
}
function fo(e2, t2, n2, r2) {
  var i2 = ho(e2);
  D && (i2[t2] = e2.getAttribute(t2), t2 === `src` || t2 === `srcset` || t2 === `href` && e2.nodeName === ro) || i2[t2] !== (i2[t2] = n2) && (t2 === `loading` && (e2[Te] = n2), n2 == null ? e2.removeAttribute(t2) : typeof n2 != `string` && _o(e2).has(t2) ? e2[t2] = n2 : e2.setAttribute(t2, n2));
}
function po(e2, t2, n2, r2, i2 = false, a2 = false) {
  var _a6;
  D && i2 && e2.nodeName === io && (`defaultValue` in n2 || `defaultChecked` in n2 || co(e2));
  var o2 = ho(e2), s2 = o2[to], c2 = !o2[no];
  let l2 = D && s2;
  l2 && O(false);
  var u2 = t2 || {}, d2 = e2.nodeName === ao, f2 = e2.nodeName === oo;
  for (var p2 in t2) !(p2 in n2) && p2[0] + p2[1] !== `$$` && (n2[p2] = null);
  n2.class ? n2.class = La(n2.class) : (r2 || n2[$a]) && (n2.class = null), n2[eo] && ((_a6 = n2.style) != null ? _a6 : n2.style = null);
  var m2 = _o(e2);
  if (e2.nodeName === io && `type` in n2 && (`value` in n2 || `__value` in n2)) {
    var h2 = n2.type;
    (h2 !== u2.type || h2 === void 0 && e2.hasAttribute(`type`)) && (u2.type = h2, fo(e2, `type`, h2, a2));
  }
  for (let i3 in n2) {
    let l3 = n2[i3];
    if (d2 && i3 === `value` && l3 == null) {
      e2.value = e2.__value = ``, u2[i3] = l3;
      continue;
    }
    if (i3 === `class`) {
      Ua(e2, e2.namespaceURI === `http://www.w3.org/1999/xhtml`, l3, r2, t2 == null ? void 0 : t2[$a], n2[$a]), u2[i3] = l3, u2[$a] = n2[$a];
      continue;
    }
    if (i3 === `style`) {
      Ga(e2, l3, t2 == null ? void 0 : t2[eo], n2[eo]), u2[i3] = l3, u2[eo] = n2[eo];
      continue;
    }
    var g2 = u2[i3];
    if (l3 !== g2 || l3 === void 0 && e2.hasAttribute(i3)) {
      u2[i3] = l3;
      var _2 = i3[0] + i3[1];
      if (_2 !== `$$`) {
        if (_2 === `on`) {
          let t3 = {}, n3 = `$$` + i3, r3 = i3.slice(2);
          var v2 = si(r3);
          if (ai(r3) && (r3 = r3.slice(0, -7), t3.capture = true), !v2 && g2) {
            if (l3 != null) continue;
            e2.removeEventListener(r3, u2[n3], t3), u2[n3] = null;
          }
          if (v2) Si(r3, e2, l3), Ci([r3]);
          else if (l3 != null) {
            let a3 = function(e3) {
              u2[i3].call(this, e3);
            };
            u2[n3] = yi(r3, e2, a3, t3);
          }
        } else if (i3 === `style`) fo(e2, i3, l3);
        else if (i3 === `autofocus`) Gt(e2, !!l3);
        else if (!s2 && (i3 === `__value` || i3 === `value` && l3 != null)) e2.value = e2.__value = l3;
        else if (i3 === `selected` && d2) Ka(e2, l3);
        else {
          var y2 = i3;
          c2 || (y2 = ui(y2));
          var b2 = y2 === `defaultValue` || y2 === `defaultChecked`;
          if (f2 && y2 === `defaultValue`) continue;
          if (l3 == null && !s2 && !b2) {
            if (o2[i3] = null, y2 === `value` || y2 === `checked`) {
              let n3 = e2, r3 = t2 === void 0;
              if (y2 === `value`) {
                let e3 = n3.defaultValue;
                n3.removeAttribute(y2), n3.defaultValue = e3, n3.value = n3.__value = r3 ? e3 : null;
              } else {
                let e3 = n3.defaultChecked;
                n3.removeAttribute(y2), n3.defaultChecked = e3, n3.checked = r3 ? e3 : false;
              }
            } else e2.removeAttribute(i3);
          } else b2 || (s2 || typeof l3 != `string`) && m2.has(y2) ? (e2[y2] = l3, y2 in o2 && (o2[y2] = E)) : typeof l3 != `function` && fo(e2, y2, l3, a2);
        }
      }
    }
  }
  return l2 && O(true), u2;
}
function mo(e2, t2, n2 = [], r2 = [], i2 = [], a2, o2 = false, s2 = false) {
  Xt(i2, n2, r2, (n3) => {
    var r3 = void 0, i3 = {}, c2 = e2.nodeName === oo, l2 = false;
    if (Sr(() => {
      var u3 = t2(...n3.map(Z)), d2 = po(e2, r3, u3, a2, o2, s2);
      if (l2 && c2) {
        var f2 = e2;
        `defaultValue` in u3 && qa(f2, u3.defaultValue), `value` in u3 && Ya(f2, u3.value);
      }
      for (let e3 of Object.getOwnPropertySymbols(i3)) u3[e3] || U(i3[e3]);
      for (let t3 of Object.getOwnPropertySymbols(u3)) {
        var p2 = u3[t3];
        t3.description === `@attach` && (!r3 || p2 !== r3[t3]) && (i3[t3] && U(i3[t3]), i3[t3] = H(() => Pa(e2, () => p2))), d2[t3] = p2;
      }
      r3 = d2;
    }), c2) {
      var u2 = e2;
      gr(() => {
        var e3 = r3;
        `defaultValue` in e3 && qa(u2, e3.defaultValue), Ya(u2, e3.value, true), Xa(u2);
      });
    }
    l2 = true;
  });
}
function ho(e2) {
  var _a6;
  return (_a6 = e2[De]) != null ? _a6 : e2[De] = { [to]: e2.nodeName.includes(`-`), [no]: e2.namespaceURI === Fe };
}
var go = /* @__PURE__ */ new Map();
function _o(e2) {
  var t2 = e2.getAttribute(`is`) || e2.nodeName, n2 = go.get(t2);
  if (n2) return n2;
  go.set(t2, n2 = /* @__PURE__ */ new Set());
  for (var r2, i2 = e2, a2 = Element.prototype; a2 !== i2; ) {
    for (var o2 in r2 = y(i2), r2) r2[o2].set && o2 !== `innerHTML` && o2 !== `textContent` && o2 !== `innerText` && n2.add(o2);
    i2 = S(i2);
  }
  return n2;
}
function vo(e2, t2, n2 = t2) {
  var r2 = /* @__PURE__ */ new WeakSet();
  Yt(e2, `input`, async (i2) => {
    var a2 = i2 ? e2.defaultValue : e2.value;
    if (a2 = bo(e2) ? xo(a2) : a2, n2(a2), F !== null && r2.add(F), await $r(), a2 !== (a2 = t2())) {
      var o2 = e2.selectionStart, s2 = e2.selectionEnd, c2 = e2.value.length;
      if (e2.value = a2 != null ? a2 : ``, s2 !== null) {
        var l2 = e2.value.length;
        o2 === s2 && s2 === c2 && l2 > c2 ? (e2.selectionStart = l2, e2.selectionEnd = l2) : (e2.selectionStart = o2, e2.selectionEnd = Math.min(s2, l2));
      }
    }
  }), (D && e2.defaultValue !== e2.value || Q(t2) == null && e2.value) && (n2(bo(e2) ? xo(e2.value) : e2.value), F !== null && r2.add(F)), vr(() => {
    var n3 = t2();
    if (e2 === document.activeElement) {
      var i2 = F;
      if (r2.has(i2)) return;
    }
    bo(e2) && n3 === xo(e2.value) || (e2.type !== `date` || n3 || e2.value) && n3 !== e2.value && (e2.value = n3 != null ? n3 : ``);
  });
}
function yo(e2, t2, n2 = t2) {
  Yt(e2, `change`, (t3) => {
    n2(t3 ? e2.defaultChecked : e2.checked);
  }), (D && e2.defaultChecked !== e2.checked || Q(t2) == null) && n2(e2.checked), vr(() => {
    e2.checked = !!t2();
  });
}
function bo(e2) {
  var t2 = e2.type;
  return t2 === `number` || t2 === `range`;
}
function xo(e2) {
  return e2 === `` ? null : +e2;
}
var So = new (_f = class {
  constructor(e2) {
    __privateAdd(this, _e_instances2);
    __privateAdd(this, _e6, /* @__PURE__ */ new WeakMap());
    __privateAdd(this, _t5);
    __privateAdd(this, _n5);
    __privateSet(this, _n5, e2);
  }
  observe(e2, t2) {
    var n2 = __privateGet(this, _e6).get(e2) || /* @__PURE__ */ new Set();
    return n2.add(t2), __privateGet(this, _e6).set(e2, n2), __privateMethod(this, _e_instances2, r_fn).call(this).observe(e2, __privateGet(this, _n5)), () => {
      var n3 = __privateGet(this, _e6).get(e2);
      n3.delete(t2), n3.size === 0 && (__privateGet(this, _e6).delete(e2), __privateGet(this, _t5).unobserve(e2));
    };
  }
}, _e6 = new WeakMap(), _t5 = new WeakMap(), _n5 = new WeakMap(), _e_instances2 = new WeakSet(), r_fn = function() {
  var _a6;
  return (_a6 = __privateGet(this, _t5)) != null ? _a6 : __privateSet(this, _t5, new ResizeObserver((t2) => {
    for (var n2 of t2) {
      _f.entries.set(n2.target, n2);
      for (var r2 of __privateGet(this, _e6).get(n2.target) || []) r2(n2);
    }
  }));
}, __publicField(_f, "entries", /* @__PURE__ */ new WeakMap()), _f)({ box: `border-box` });
function Co(e2, t2, n2) {
  var r2 = So.observe(e2, () => n2(e2[t2]));
  gr(() => (Q(() => n2(e2[t2])), r2));
}
function wo(e2, t2) {
  return e2 === t2 || (e2 == null ? void 0 : e2[Se]) === t2;
}
function To(e2 = Mt(), t2, n2, r2) {
  var i2 = M.r, a2 = q;
  return gr(() => {
    var o2, s2;
    return vr(() => {
      o2 = s2, s2 = (r2 == null ? void 0 : r2()) || [], Q(() => {
        wo(n2(...s2), e2) || (t2(e2, ...s2), o2 && wo(n2(...o2), e2) && t2(null, ...o2));
      });
    }), () => {
      let r3 = a2;
      for (; r3 !== i2 && r3.parent !== null && r3.parent.f & 33554432; ) r3 = r3.parent;
      let o3 = () => {
        s2 && wo(n2(...s2), e2) && t2(null, ...s2);
      }, c2 = r3.teardown;
      r3.teardown = () => {
        o3(), c2 == null ? void 0 : c2();
      };
    };
  }), e2;
}
var Eo = { get(e2, t2) {
  if (!e2.exclude.has(t2)) return e2.props[t2];
}, set(e2, t2) {
  return false;
}, getOwnPropertyDescriptor(e2, t2) {
  if (!e2.exclude.has(t2) && t2 in e2.props) return { enumerable: true, configurable: true, value: e2.props[t2] };
}, has(e2, t2) {
  return !e2.exclude.has(t2) && t2 in e2.props;
}, ownKeys(e2) {
  return Reflect.ownKeys(e2.props).filter((t2) => !e2.exclude.has(t2));
} };
function Do(e2, t2, n2) {
  return new Proxy({ props: e2, exclude: t2 }, Eo);
}
function Oo(e2, t2, n2, r2) {
  var _a6, _b2;
  var i2 = true, a2 = !!(n2 & 8), o2 = !!(n2 & 16), s2 = r2, c2 = true, l2 = void 0, u2 = () => o2 && i2 ? (l2 != null ? l2 : l2 = en(r2), Z(l2)) : (c2 && (c2 = false, s2 = o2 ? Q(r2) : r2), s2);
  let d2;
  if (a2) {
    var f2 = Se in e2 || we in e2;
    d2 = (_b2 = (_a6 = v(e2, t2)) == null ? void 0 : _a6.set) != null ? _b2 : f2 && t2 in e2 ? (n3) => e2[t2] = n3 : void 0;
  }
  var p2, m2 = false;
  a2 ? [p2, m2] = Wt(() => e2[t2]) : p2 = e2[t2], p2 === void 0 && r2 !== void 0 && (p2 = u2(), d2 && (i2 && ut(t2), d2(p2)));
  var h2 = i2 ? () => {
    var n3 = e2[t2];
    return n3 === void 0 ? u2() : (c2 = true, n3);
  } : () => {
    var n3 = e2[t2];
    return n3 !== void 0 && (s2 = void 0), n3 === void 0 ? s2 : n3;
  };
  if (i2 && !(n2 & 4)) return h2;
  if (d2) {
    var g2 = e2.$$legacy;
    return function(e3, t3) {
      return arguments.length > 0 ? ((!i2 || !t3 || g2 || m2) && d2(t3 ? h2() : e3), e3) : h2();
    };
  }
  var _2 = false, y2 = (n2 & 1 ? en : an)(() => (_2 = false, h2()));
  a2 && Z(y2);
  var b2 = q;
  return function(e3, t3) {
    if (arguments.length > 0) {
      let n3 = t3 ? Z(y2) : i2 && a2 ? Hn(e3) : e3;
      return L(y2, n3), _2 = true, s2 !== void 0 && (s2 = n3), e3;
    }
    return Fr && _2 || b2.f & 16384 ? y2.v : Z(y2);
  };
}
function ko(e2) {
  return class extends Ao {
    constructor(t2) {
      super({ component: e2, ...t2 });
    }
  };
}
var Ao = (_g = class {
  constructor(e2) {
    __privateAdd(this, _e7);
    __privateAdd(this, _t6);
    var _a6, _b2;
    var t2 = /* @__PURE__ */ new Map(), n2 = (e3, n3) => {
      var r3 = In(n3, false, false);
      return t2.set(e3, r3), r3;
    };
    let r2 = new Proxy({ ...e2.props || {}, $$events: {} }, { get(e3, r3) {
      var _a7;
      return Z((_a7 = t2.get(r3)) != null ? _a7 : n2(r3, Reflect.get(e3, r3)));
    }, has(e3, r3) {
      var _a7;
      return r3 === we || (Z((_a7 = t2.get(r3)) != null ? _a7 : n2(r3, Reflect.get(e3, r3))), Reflect.has(e3, r3));
    }, set(e3, r3, i2) {
      var _a7;
      return L((_a7 = t2.get(r3)) != null ? _a7 : n2(r3, i2), i2), Reflect.set(e3, r3, i2);
    } });
    __privateSet(this, _t6, (e2.hydrate ? Gi : Wi)(e2.component, { target: e2.target, anchor: e2.anchor, props: r2, context: e2.context, intro: (_a6 = e2.intro) != null ? _a6 : false, recover: e2.recover, transformError: e2.transformError })), (!((_b2 = e2 == null ? void 0 : e2.props) == null ? void 0 : _b2.$$host) || e2.sync === false) && xn(), __privateSet(this, _e7, r2.$$events);
    for (let e3 of Object.keys(__privateGet(this, _t6))) e3 !== `$set` && e3 !== `$destroy` && e3 !== `$on` && _(this, e3, { get() {
      return __privateGet(this, _t6)[e3];
    }, set(t3) {
      __privateGet(this, _t6)[e3] = t3;
    }, enumerable: true });
    __privateGet(this, _t6).$set = (e3) => {
      Object.assign(r2, e3);
    }, __privateGet(this, _t6).$destroy = () => {
      Yi(__privateGet(this, _t6));
    };
  }
  $set(e2) {
    __privateGet(this, _t6).$set(e2);
  }
  $on(e2, t2) {
    __privateGet(this, _e7)[e2] = __privateGet(this, _e7)[e2] || [];
    let n2 = (...e3) => t2.call(this, ...e3);
    return __privateGet(this, _e7)[e2].push(n2), () => {
      __privateGet(this, _e7)[e2] = __privateGet(this, _e7)[e2].filter((e3) => e3 !== n2);
    };
  }
  $destroy() {
    __privateGet(this, _t6).$destroy();
  }
}, _e7 = new WeakMap(), _t6 = new WeakMap(), _g);
function jo(e2, t2) {
  var _a6;
  if (Xe(`hydratable`), D) {
    let t3 = (_a6 = window.__svelte) == null ? void 0 : _a6.h;
    if (t3 == null ? void 0 : t3.has(e2)) return t3.get(e2);
    ze(e2);
  }
  return t2();
}
var Mo = c({ afterUpdate: () => zo, beforeUpdate: () => Ro, createContext: () => Tt, createEventDispatcher: () => Lo, createRawSnippet: () => ga, flushSync: () => xn, fork: () => kn, getAbortSignal: () => No, getAllContexts: () => kt, getContext: () => Et, hasContext: () => Ot, hydratable: () => jo, hydrate: () => Gi, mount: () => Wi, onDestroy: () => Fo, onMount: () => Po, setContext: () => Dt, settled: () => ei, tick: () => $r, unmount: () => Yi, untrack: () => Q });
function No() {
  var _a6;
  return W === null && st(), ((_a6 = W.ac) != null ? _a6 : W.ac = new AbortController()).signal;
}
function Po(e2) {
  M === null && Ze(`onMount`), dr(() => {
    let t2 = Q(e2);
    if (typeof t2 == `function`) return t2;
  });
}
function Fo(e2) {
  M === null && Ze(`onDestroy`), Po(() => () => Q(e2));
}
function Io(e2, t2, { bubbles: n2 = false, cancelable: r2 = false } = {}) {
  return new CustomEvent(e2, { detail: t2, bubbles: n2, cancelable: r2 });
}
function Lo() {
  let e2 = M;
  return e2 === null && Ze(`createEventDispatcher`), (t2, n2, r2) => {
    var _a6;
    let i2 = (_a6 = e2.s.$$events) == null ? void 0 : _a6[t2];
    if (i2) {
      let a2 = p(i2) ? i2.slice() : [i2], o2 = Io(t2, n2, r2);
      for (let t3 of a2) t3.call(e2.x, o2);
      return !o2.defaultPrevented;
    }
    return true;
  };
}
function Ro(e2) {
  M === null && Ze(`beforeUpdate`), M.l === null && lt(`beforeUpdate`), Bo(M).b.push(e2);
}
function zo(e2) {
  M === null && Ze(`afterUpdate`), M.l === null && lt(`afterUpdate`), Bo(M).a.push(e2);
}
function Bo(e2) {
  var _a6;
  var t2 = e2.l;
  return (_a6 = t2.u) != null ? _a6 : t2.u = { a: [], b: [], m: [] };
}
export {
  ei as $,
  ma as A,
  vt as At,
  Pi as B,
  f as Bt,
  Na as C,
  Gt as Ct,
  ka as D,
  At as Dt,
  Oa as E,
  jt as Et,
  ea as F,
  C as Ft,
  Ci as G,
  Mi as H,
  u as Ht,
  Ui as I,
  oe as It,
  bi as J,
  Si as K,
  zi as L,
  s as Lt,
  ia as M,
  We as Mt,
  ra as N,
  Ue as Nt,
  _a as O,
  Dt as Ot,
  ta as P,
  ae as Pt,
  K as Q,
  Li as R,
  o as Rt,
  Pa as S,
  rn as St,
  ja as T,
  Et as Tt,
  Ii as U,
  Ai as V,
  d as Vt,
  Ni as W,
  W as X,
  vi as Y,
  Z,
  Ya as _,
  L as _t,
  Oo as a,
  mr as at,
  Ua as b,
  zn as bt,
  Co as c,
  pr as ct,
  mo as d,
  Zn as dt,
  $r as et,
  co as f,
  Qn as ft,
  Xa as g,
  Bn as gt,
  lo as h,
  Hn as ht,
  ko as i,
  gr as it,
  ca as j,
  gt as jt,
  ha as k,
  bt as kt,
  yo as l,
  Kn as lt,
  uo as m,
  er as mt,
  Fo as n,
  Ur as nt,
  Do as o,
  yr as ot,
  fo as p,
  $n as pt,
  xi as q,
  Po as r,
  br as rt,
  To as s,
  dr as st,
  Mo as t,
  Q as tt,
  vo as u,
  Gn as ut,
  Ka as v,
  Pn as vt,
  Ma as w,
  Ht as wt,
  La as x,
  an as xt,
  Ga as y,
  Fn as yt,
  Fi as z,
  c as zt
};
