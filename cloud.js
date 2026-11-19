/* Student Audit cloud: sign-in with student ID + 6-digit PIN, and saving work to Firebase (project mkt303-audit).
   A student's login is the Firebase email/password account s0xxxxx@student.mnu.edu.mv with the PIN as password.
   PIN reset (admin.html): pins/{sid}.n counts resets. After a reset the login is s0xxxxx+pN@student.mnu.edu.mv,
   so the student makes a new PIN without email. Their work stays under the student ID.
   No email is ever sent. Document IDs use the small-letter ID (s000001). See firestore.rules. */
(function () {
  "use strict";
  var CFG = { apiKey: "AIzaSyCCt5K4xpbpleP4Qe5d4_WYH-qCIaWmzXM", authDomain: "mkt303-audit.firebaseapp.com", projectId: "mkt303-audit", storageBucket: "mkt303-audit.firebasestorage.app", messagingSenderId: "507366722398", appId: "1:507366722398:web:5d547cb45b4e27873e1dcf" };
  var ok = typeof firebase !== "undefined";
  if (ok && !firebase.apps.length) firebase.initializeApp(CFG);
  var auth = ok ? firebase.auth() : null, db = ok ? firebase.firestore() : null;
  var DOMAIN = "@student.mnu.edu.mv";
  function mail(sid) { return String(sid).toLowerCase() + DOMAIN; }
  function low(sid) { return String(sid).toLowerCase(); }
  function sidOf(user) { var m = user && user.email && /^(s0\d{5})(\+p\d+)?@student\.mnu\.edu\.mv$/i.exec(user.email); return m ? m[1].toUpperCase() : ""; }
  /* PIN resets for this ID: {n, made}. n = resets so far, made = the reset the student has made a new PIN for. Old rules or no reset: n = 0. */
  function pins(sid) { return db.collection("pins").doc(low(sid)).get().then(function (d) { var v = d.exists ? d.data() : {}; return { n: v.n || 0, made: v.made || 0 }; }, function () { return { n: 0, made: 0 }; }); }
  function login(sid, n) { return n ? low(sid) + "+p" + n + DOMAIN : mail(sid); }
  function resetWaiting(p) { return p.n > 0 && p.made !== p.n; }
  function code(e) { return (e && e.code) || ""; }

  /* Plain-English messages for students */
  function say(e) {
    var c = code(e);
    if (c === "auth/invalid-login-credentials" || c === "auth/invalid-credential" || c === "auth/wrong-password" || c === "auth/user-not-found") return "The student ID or PIN is not right. First time here? Tap Create a PIN.";
    if (c === "auth/email-already-in-use") return "This student ID already has a PIN. Tap Sign in. Forgot your PIN? Ask your lecturer to reset it.";
    if (c === "auth/too-many-requests") return "Too many tries. Wait a few minutes, then try again.";
    if (c === "auth/network-request-failed" || c === "unavailable") return "No internet connection. Check your connection and try again.";
    if (c === "auth/weak-password") return "The PIN must be 6 numbers.";
    if (c === "pin-reset") return "Your lecturer reset your PIN. Tap First time: create a PIN, and make a new one. Your work is kept.";
    if (c === "not-on-list") return "This ID is not on the MKT303 class list. Check the number, or ask your lecturer to add you.";
    return "Something went wrong (" + (c || (e && e.message) || "unknown") + "). Try again.";
  }

  /* Is this signed-in student on the class list? Rules only let them read their own entry. */
  function onList(sid) { return db.collection("roster").doc(low(sid)).get().then(function (d) { return d.exists; }, function () { return false; }); }

  function signIn(sid, pin) {
    return pins(sid).then(function (p) {
      return auth.signInWithEmailAndPassword(login(sid, p.n), pin).then(function (cr) {
        return onList(sid).then(function (yes) { if (!yes) return auth.signOut().then(function () { throw { code: "not-on-list" }; }); return cr.user; });
      }, function (e) { throw resetWaiting(p) && code(e) !== "auth/too-many-requests" && code(e) !== "auth/network-request-failed" ? { code: "pin-reset" } : e; });
    });
  }
  function create(sid, pin, name) {
    return pins(sid).then(function (p) {
      return auth.createUserWithEmailAndPassword(login(sid, p.n), pin).then(function (cr) {
        return onList(sid).then(function (yes) {
          if (!yes) return cr.user.delete().catch(function () {}).then(function () { return auth.signOut(); }).then(function () { throw { code: "not-on-list" }; });
          var done = p.n ? db.collection("pins").doc(low(sid)).update({ made: p.n }).catch(function () {}) : Promise.resolve();
          return done.then(function () { return db.collection("progress").doc(low(sid)).set({ name: name, sid: sid, created: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true }); }).then(function () { return cr.user; });
        });
      });
    });
  }
  /* Lecturer only (rules): one more reset for this ID. The old PIN stops working; the student makes a new one. */
  function resetPin(sid) { return db.collection("pins").doc(low(sid)).set({ n: firebase.firestore.FieldValue.increment(1), at: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true }); }
  function profile(sid) { return db.collection("progress").doc(low(sid)).get().then(function (d) { return d.exists ? d.data() : null; }); }
  function saveState(sid, S, name) {
    return db.collection("progress").doc(low(sid)).set({ name: name || "", sid: sid, state: JSON.stringify(S), step: S.step || 0, business: (S.biz && S.biz.name) || "", savedAt: S.savedAt || Date.now(), updated: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
  }
  function saveImg(sid, id, data) { var r = db.collection("progress").doc(low(sid)).collection("img").doc(id); return data ? r.set({ d: data, at: Date.now() }) : r.delete(); }
  function loadImgs(sid) { return db.collection("progress").doc(low(sid)).collection("img").get().then(function (q) { var o = {}; q.forEach(function (d) { if (d.data().d) o[d.id] = d.data().d; }); return o; }); }
  function submit(sid, info) { info.at = firebase.firestore.FieldValue.serverTimestamp(); return db.collection("submissions").doc(low(sid)).set(info, { merge: true }); }
  /* Wait for Firebase to tell us who is signed in (it remembers the login on this device). */
  function ready() { return new Promise(function (res) { if (!auth) { res(null); return; } var off = auth.onAuthStateChanged(function (u) { off(); res(u); }); }); }

  window.SAC = { ok: ok, auth: auth, db: db, mail: mail, low: low, sidOf: sidOf, say: say, pins: pins, resetWaiting: resetWaiting, resetPin: resetPin, signIn: signIn, create: create, profile: profile, saveState: saveState, saveImg: saveImg, loadImgs: loadImgs, submit: submit, ready: ready, signOut: function () { return auth ? auth.signOut() : Promise.resolve(); } };
})();
