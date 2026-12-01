// TB WIKI 웹: 검색 · 문서 읽기 · 쓰기(새 문서·수정·삭제) · 구글 로그인. 설계: TB_WIKI_웹_설계.md
(function () {
  "use strict";
  var API = "https://script.google.com/macros/s/AKfycbx1cyW3A7mH1uV_fGaE3WZkbq52VRRdGrIPuFqe-3uBCmKPVbwlBFIq7BICj6Yl-n4/exec";
  var esc = NFM.esc, $ = function (id) { return document.getElementById(id); };
  var S = { docs: [], user: null, cfg: {}, t: store("tbw_t") || "", opts: null, docCache: {}, ready: false };

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; }

  // ── 서버 부르기 ────────────────────────────────────────────────
  // 본문을 글자(text/plain)로 보내 브라우저의 사전 확인 요청을 피함(Apps Script가 그 요청을 못 받음)
  function api(a, body, again) {
    body = body || {}; body.a = a; body.t = S.t;
    return fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), redirect: "follow" })
      .then(function (r) { return r.json(); })
      // 구글 서버가 가끔 오류 화면을 돌려줌 → 읽기 요청은 한 번 더 시도(쓰기는 두 번 들어갈 수 있어 다시 하지 않음)
      .catch(function (e) { if (!again && /^(list|doc|meta|search|misses)$/.test(a)) return new Promise(function (ok) { setTimeout(ok, 600); }).then(function () { return api(a, body, true); }); throw new Error("서버에 닿지 못했어요. 잠시 뒤 다시 해 주세요."); })
      .then(function (j) { if (!j.ok) { var e = new Error(j.message || "요청을 처리하지 못했어요"); e.kind = j.error; throw e; } return j; });
  }
  function loadList() {
    return api("list").then(function (j) {
      S.docs = j.docs || []; S.user = j.user; S.cfg = j.cfg || {}; S.ready = true;
      S.popular = j.popular || []; S.recent = j.recent || []; S.homeAt = Date.now(); S.body = {};
      if (S.t && !j.user) { S.t = ""; store("tbw_t", null); }          // 로그인 기한이 끝남
      store("tbw_docs", JSON.stringify(S.user ? [] : S.docs));          // 공개 목록만 기기에 남김(다음에 바로 보이게)
      drawUser();
    });
  }

  // ── 검색 ──────────────────────────────────────────────────────
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  function cho(s) { var r = ""; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i) - 44032; r += (c >= 0 && c < 11172) ? CHO[Math.floor(c / 588)] : s[i]; } return r; }
  function norm(s) { return String(s || "").replace(/\s+/g, "").toLowerCase(); }
  function search(q) {
    var k = norm(q); if (!k) return [];
    var only = /^[ㄱ-ㅎ]+$/.test(k), hits = [];
    S.docs.forEach(function (d) {
      var t = norm(d.title), a = norm(d.alias), sc = only ? (cho(t).indexOf(k) >= 0 ? 3 : cho(a).indexOf(k) >= 0 ? 1 : 0)
        : (t.indexOf(k) === 0 ? 4 : t.indexOf(k) > 0 ? 3 : a.indexOf(k) >= 0 ? 2 : norm(d.kind).indexOf(k) >= 0 ? 1 : 0);
      if (sc) hits.push([sc, d]);
    });
    hits.sort(function (x, y) { return y[0] - x[0] || (x[1].title < y[1].title ? -1 : 1); });
    return hits.map(function (h) { return h[1]; });
  }
  // 본문 검색: 서버가 그 사람이 볼 수 있는 문서 안에서만 찾아 걸린 문장 한 줄씩 돌려줌. 결과는 검색어별로 기억
  // 못 찾은 검색어는 서버가 숫자만 기록(log). 같은 말은 한 번만 보냄
  var logged = {};
  function bodySearch(term) {
    var k = norm(term); if (!k) return Promise.resolve([]);
    if (S.body && S.body[k]) return Promise.resolve(S.body[k]);
    var log = !logged[k]; logged[k] = 1;
    return api("search", { q: term, log: log }).then(function (j) {
      var list = (j.hits || []).filter(function (h) { return docById(h.id); });
      (S.body = S.body || {})[k] = list; return list;
    });
  }
  function hl(h) { var s = String(h.s || ""), a = h.h || [0, 0]; return esc(s.slice(0, a[0])) + "<b>" + esc(s.slice(a[0], a[1])) + "</b>" + esc(s.slice(a[1])); }
  function docById(id) { for (var i = 0; i < S.docs.length; i++) if (S.docs[i].id === id) return S.docs[i]; return null; }
  function hex(u) { var m = String(u || "").split(/[?#]/)[0].replace(/-/g, "").match(/[0-9a-f]{32}/gi); return m ? m[m.length - 1].toLowerCase() : ""; }
  // Notion 주소가 위키 문서를 가리키면 위키 안에서 열기
  function linkTo(u) {
    if (!/notion\.(so|com|site)/i.test(u)) return null;
    var h = hex(u); if (!h) return null;
    for (var i = 0; i < S.docs.length; i++) if (S.docs[i].id === h || hex(S.docs[i].src) === h) return "#/d/" + S.docs[i].id;
    return null;
  }
  // 블로그(단 HOME)로 가는 줄·방문자 카운터는 위키에서 숨김
  var NOPT = { link: linkTo, skipEmbed: function (u) { return /dan-butfit\.github\.io\/danhome/.test(u); },
    skipPara: function (t) { return /4236c4cd1aa28167be3df7599acbf72b/.test(t || ""); } };

  // ── 화면 틀 ────────────────────────────────────────────────────
  var main = $("main"), q = $("q"), dd = $("dd"), sel = -1;
  function badge(d) { return d.kind || ""; }
  function lock(d) { return d.scope === "내부" ? " 🔒" : d.scope === "관계자" ? " 🔑" : ""; }
  function row(d) {
    return '<a class="it" role="option" href="#/d/' + d.id + '"><span class="it-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + (d.status && d.status !== "시행 중" ? ' <em class="st">' + esc(d.status) + "</em>" : "") + '</span><span class="k">' + esc(badge(d)) + "</span></a>";
  }
  function bodyRow(h) {
    var d = docById(h.id);
    return '<a class="it it-b" role="option" href="#/d/' + d.id + '"><span class="it-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + '</span><span class="it-s">' + hl(h) + "</span></a>";
  }
  var bodyTimer = null;
  function suggest() {
    var term = q.value, k = norm(term), hits = search(term).slice(0, 6); sel = -1;
    clearTimeout(bodyTimer);
    if (!k) { dd.style.display = "none"; return; }
    var shown = {}; hits.forEach(function (d) { shown[d.id] = 1; });
    function draw(body) {
      var more = (body || []).filter(function (h) { return !shown[h.id]; }).slice(0, 5);
      dd.innerHTML = hits.map(row).join("") +
        (more.length ? '<div class="dd-h">본문에서</div>' + more.map(bodyRow).join("")
          : !hits.length ? '<div class="em">' + (!S.ready || !body ? (S.ready ? "본문에서 찾는 중…" : "불러오는 중…") : "찾는 문서가 없어요") + "</div>" : "");
      dd.style.display = "block";
    }
    var cached = S.body && S.body[k];
    draw(cached || null);
    if (cached || !S.ready) return;
    // 입력을 잠깐(0.4초) 멈추면 본문에서도 찾음
    bodyTimer = setTimeout(function () {
      bodySearch(term).then(function (list) { if (norm(q.value) === k && dd.style.display !== "none") { var s0 = sel; draw(list); sel = s0; mark(); } })
        .catch(function () { if (norm(q.value) === k && !hits.length) draw([]); });
    }, 400);
  }
  function mark() { [].forEach.call(dd.querySelectorAll(".it"), function (el, i) { el.classList.toggle("on", i === sel); }); }
  q.addEventListener("input", suggest);
  q.addEventListener("focus", suggest);
  q.addEventListener("keydown", function (e) {
    var a = dd.querySelectorAll(".it");
    if (e.key === "ArrowDown" && a.length) { sel = Math.min(sel + 1, a.length - 1); mark(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && a.length) { sel = Math.max(sel - 1, 0); mark(); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); q.blur(); dd.style.display = "none"; if (sel >= 0 && a[sel]) location.hash = a[sel].getAttribute("href"); else if (norm(q.value)) location.hash = "#/s/" + encodeURIComponent(q.value.trim()); }
    else if (e.key === "Escape") { dd.style.display = "none"; }
  });
  document.addEventListener("click", function (e) { if (!e.target.closest(".sb")) dd.style.display = "none"; });

  function setMode(m) { document.body.className = m; window.scrollTo(0, 0); }
  function title(t) { document.title = t ? t + " · TB WIKI" : "TB WIKI"; }
  function note(msg, kind) { return '<p class="state' + (kind ? " " + kind : "") + '">' + esc(msg) + "</p>"; }
  function fmtDate(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // 쓰기(새 문서·수정·삭제)는 아직 숨김(단 쌤 12/1: 혼란 방지, 어느 정도 개발된 뒤 다시 켬). 켜려면 true로
  var WRITE_ON = false;
  function canEdit() { return WRITE_ON && S.user && S.user.level >= 3; }

  // ── 화면: 첫 화면 · 검색 결과 ───────────────────────────────────
  function viewHome() {
    setMode("home"); title(""); q.value = ""; dd.style.display = "none";
    main.innerHTML = (canEdit() ? '<p class="home-act"><a class="btn ghost" href="#/new">새 문서 쓰기</a></p>' : "") + posRow("") + '<div class="hc" id="hc"></div>';
    drawCards();
    // 문서를 보고 돌아오면 순위를 새로 받아 옴(30초에 한 번까지)
    if (S.ready && Date.now() - (S.homeAt || 0) > 30000) refreshHome();
  }
  function refreshHome() {
    return api("home").then(function (j) { S.popular = j.popular || []; S.recent = j.recent || []; S.homeAt = Date.now(); drawCards(); }).catch(function () {});
  }
  // 첫 화면을 켜 두면 1분마다 순위를 새로 받음(창이 안 보일 때는 쉼)
  setInterval(function () { if (S.ready && document.body.className === "home" && !document.hidden) refreshHome(); }, 60000);
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 첫 화면 카드 2개: 실시간 인기 문서(지난 7일 열람 합, 어제 이 시각 대비 순위 변동) · 최근 편집된 문서. 각 5개
  var cardsKey = "";
  function drawCards() {
    var hc = $("hc"); if (!hc) return;
    if (!S.ready) { hc.innerHTML = ""; cardsKey = ""; return; }
    function pick(list) { return (list || []).map(function (x) { var d = docById(x.id); return d ? { d: d, x: x } : null; }).filter(Boolean).slice(0, 5); }
    var pop = pick(S.popular), rec = pick(S.recent);
    var key = JSON.stringify([pop.map(function (r) { return r.d.id + (r.x.isNew ? "n" : r.x.d || 0); }), rec.map(function (r) { return r.d.id + r.x.edited; })]);
    if (key === cardsKey && hc.firstChild) return;      // 바뀐 게 없으면 다시 그리지 않음(애니메이션 반복 방지)
    var again = !!cardsKey && !!hc.firstChild;          // 이미 그려진 카드를 고쳐 그림 → 들어오는 애니메이션 대신 자리 바꾸기
    cardsKey = key;
    function mv(x) {
      if (x.isNew) return '<span class="mv nw" title="어제 이 시각에는 순위에 없었어요">NEW</span>';
      if (x.d > 0) return '<span class="mv up" title="어제 이 시각보다 ' + x.d + '계단 올라감">▲' + x.d + "</span>";
      if (x.d < 0) return '<span class="mv dn" title="어제 이 시각보다 ' + (-x.d) + '계단 내려감">▼' + (-x.d) + "</span>";
      return "";
    }
    function li(r, i, right) {
      return '<li style="--i:' + i + '" data-id="' + r.d.id + '"><a href="#/d/' + r.d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + (r.d.icon ? esc(r.d.icon) + " " : "") + esc(r.d.title || "제목 없음") + lock(r.d) + "</span>" + (right ? '<span class="w">' + right + "</span>" : "") + "</a></li>";
    }
    function card(head, rows, cls) { return '<section class="hcard' + (cls ? " " + cls : "") + '">' + head + (rows.length ? "<ol>" + rows.join("") + "</ol>" : '<p class="none">아직 기록이 없어요</p>') + "</section>"; }
    // FLIP: 다시 그리기 전 줄 위치를 재 두고, 새로 그린 뒤 그 차이만큼 되돌렸다가 제자리로 미끄러지게 함
    var before = {};
    if (again && !still) [].forEach.call(hc.querySelectorAll(".pop li[data-id]"), function (el) { before[el.getAttribute("data-id")] = el.getBoundingClientRect().top; });
    hc.innerHTML =
      card('<h2><i class="live" aria-hidden="true"></i>실시간 인기 문서 <small>(지난 7일 누적 기준)</small></h2>', pop.map(function (r, i) { return li(r, i, mv(r.x)); }), "pop") +
      card("<h2>최근 편집된 문서</h2>", rec.map(function (r, i) { return li(r, i, fmtDate(r.x.edited).slice(5).replace("-", ".")); }));
    if (!again) return;
    hc.classList.add("upd");                            // 고쳐 그릴 때는 줄이 처음부터 보임
    if (still) return;
    [].forEach.call(hc.querySelectorAll(".pop li[data-id]"), function (el) {
      var t0 = before[el.getAttribute("data-id")], dy = t0 == null ? 0 : t0 - el.getBoundingClientRect().top;
      if (t0 == null) { el.style.opacity = "0"; } else if (dy) { el.style.transform = "translateY(" + dy + "px)"; } else return;
      el.style.transition = "none";
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        el.style.transition = "transform .6s cubic-bezier(.2,.7,.2,1), opacity .5s ease"; el.style.transform = ""; el.style.opacity = "";
      }); });
    });
  }
  // 포지션별 입구: 표의 '대상 포지션'(여러 선택). 순서는 '읽는 순서' 오름차순(빈 값은 맨 뒤) → 문서 이름순. 그림은 나중에 넣음
  var POS = ["프리랜서", "풀타임", "헤드", "총괄"];
  function posRow(cur) {
    return '<nav class="pos" aria-label="포지션별 문서"><span class="pos-l">포지션별로 읽기</span><span class="pos-b">' + POS.map(function (p) {
      return '<a href="#/p/' + encodeURIComponent(p) + '"' + (p === cur ? ' class="on" aria-current="page"' : "") + ">" + esc(p) + "</a>";
    }).join("") + "</span></nav>";
  }
  function iGa(w) { var c = String(w).charCodeAt(w.length - 1) - 44032; return c >= 0 && c < 11172 && c % 28 ? "이" : "가"; }
  function viewPos(name) {
    setMode("page"); title(name); q.value = "";
    var list = S.docs.filter(function (d) { return (d.pos || []).indexOf(name) >= 0; }).sort(function (a, b) {
      var x = a.order == null ? Infinity : a.order, y = b.order == null ? Infinity : b.order;
      return x - y || String(a.title || "").localeCompare(String(b.title || ""), "ko");
    });
    main.innerHTML = posRow(name) + '<h1 class="rt">' + esc(name) + iGa(name) + " 먼저 읽을 문서</h1>" +
      (list.length ? '<ol class="pl">' + list.map(function (d, i) {
        return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</span>" + (d.kind ? '<span class="k">' + esc(d.kind) + "</span>" : "") + "</a></li>";
      }).join("") + "</ol>" : note(S.ready ? "아직 문서가 없어요" : "불러오는 중…"));
  }
  // 분류(종류)별 문서 목록. 문서 위쪽 '분류' 줄에서 들어옴
  function viewKind(name) {
    setMode("page"); title(name); q.value = "";
    var list = S.docs.filter(function (d) { return d.kind === name; }).sort(function (a, b) {
      var x = a.order == null ? Infinity : a.order, y = b.order == null ? Infinity : b.order;
      return x - y || String(a.title || "").localeCompare(String(b.title || ""), "ko");
    });
    main.innerHTML = '<p class="crumb">분류</p><h1 class="rt">' + esc(name) + ' <span class="cnt">' + list.length + "건</span></h1>" +
      (list.length ? '<ol class="pl">' + list.map(function (d, i) {
        return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</span>" + ((d.pos || []).length ? '<span class="k">' + esc(d.pos.join(", ")) + "</span>" : "") + "</a></li>";
      }).join("") + "</ol>" : note(S.ready ? "아직 문서가 없어요" : "불러오는 중…"));
  }
  function viewResults(term) {
    setMode("page"); title(term); q.value = term;
    var hits = search(term), shown = {};
    hits.forEach(function (d) { shown[d.id] = 1; });
    function draw(body) {
      var more = (body || []).filter(function (h) { return !shown[h.id]; }), n = hits.length + more.length;
      main.innerHTML = '<h1 class="rt">' + esc(term) + (body ? ' <span class="cnt">' + n + "건</span>" : "") + "</h1>" +
        (hits.length ? '<div class="res">' + hits.map(function (d) {
          return '<a class="r" href="#/d/' + d.id + '"><span class="r-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title) + lock(d) + '</span><span class="r-m">' + esc([badge(d), d.alias].filter(Boolean).join(" · ")) + "</span></a>";
        }).join("") + "</div>" : "") +
        (more.length ? '<h2 class="rh">본문에서</h2><div class="res">' + more.map(function (h) {
          var d = docById(h.id);
          return '<a class="r" href="#/d/' + d.id + '"><span class="r-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title) + lock(d) + '</span><span class="r-s">' + hl(h) + "</span></a>";
        }).join("") + "</div>" : "") +
        (!body ? note(S.ready ? "본문에서 찾는 중…" : "불러오는 중…") : !n ? note("찾는 문서가 없어요. 다른 말로 찾아보세요.") : "");
    }
    draw(null);
    if (!S.ready) return;
    bodySearch(term).then(function (list) { if (location.hash === "#/s/" + encodeURIComponent(term)) draw(list); })
      .catch(function () { if (location.hash === "#/s/" + encodeURIComponent(term)) draw([]); });
  }

  // ── 화면: 못 찾은 검색어(편집 권한만. 메뉴·링크 없이 주소 #/misses 로만) ──
  function viewMisses() {
    if (!S.ready) { setMode("page"); title(""); main.innerHTML = note("불러오는 중…"); return; }
    if (!S.user || S.user.level < 3) { viewHome(); return; }
    setMode("page"); title("못 찾은 검색어"); q.value = "";
    main.innerHTML = '<h1 class="rt">못 찾은 검색어</h1>' + note("불러오는 중…");
    api("misses").then(function (j) {
      if (location.hash !== "#/misses") return;
      var list = j.misses || [];
      main.innerHTML = '<h1 class="rt">못 찾은 검색어 <span class="cnt">최근 30일 · ' + list.length + "개</span></h1>" +
        (list.length ? '<ol class="pl ms">' + list.map(function (m, i) {
          return '<li><a href="#/s/' + encodeURIComponent(m.q) + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(m.q) + '</span><span class="k">' + m.n + "회 · " + esc(String(m.last || "").slice(4, 6) + "." + String(m.last || "").slice(6, 8)) + "</span></a></li>";
        }).join("") + "</ol>" : note("아직 기록이 없어요"));
    }).catch(function (e) { if (e.kind === "forbidden") viewHome(); else main.innerHTML = note(e.message, "bad"); });
  }

  // ── 화면: 문서 ─────────────────────────────────────────────────
  function fetchDoc(id, fresh) {
    if (!fresh && S.docCache[id]) return Promise.resolve(S.docCache[id]);
    return api("doc", { id: id }).then(function (j) { S.docCache[id] = j; return j; });
  }
  function viewDoc(id) {
    setMode("page"); q.value = ""; var known = docById(id);
    title(known ? known.title : "");
    main.innerHTML = '<article class="doc"><h1>' + esc(known ? known.title : "") + "</h1>" + note("불러오는 중…") + "</article>";
    fetchDoc(id).then(function (j) {
      if (location.hash !== "#/d/" + id) return;
      var d = j.doc, r = NFM.toHtml(j.md, Object.assign({ lead: true }, NOPT)); title(d.title);
      var known2 = docById(d.id) || {}, kind = d.kind || known2.kind || "", pos = d.pos || known2.pos || [];
      // 목차: ## / ### 제목(제목 토글 포함)에서 만들고 나무위키처럼 1. / 1.1. 번호
      var toc = r.toc.filter(function (t) { return t.lv <= 3; }), top = Math.min.apply(null, toc.map(function (t) { return t.lv; }).concat([9])), cnt = [0, 0, 0, 0];
      toc.forEach(function (t) {
        var k = Math.min(t.lv - top, 2); cnt[k]++; for (var z = k + 1; z < cnt.length; z++) cnt[z] = 0;
        t.no = cnt.slice(0, k + 1).map(function (x) { return x || 1; }).join(".") + "."; t.k = k;
        if (/^\s*\d+(\.\d+)*[.)]?\s/.test(t.html.replace(/<[^>]+>/g, ""))) t.no = "";   // 제목에 번호를 직접 쓴 문서는 번호를 덧붙이지 않음
      });
      var cats = (kind ? ['<a href="#/k/' + encodeURIComponent(kind) + '">' + esc(kind) + "</a>"] : []).concat(pos.map(function (p) { return '<a href="#/p/' + encodeURIComponent(p) + '">' + esc(p) + "</a>"; }));
      var tocHtml = toc.length >= 2 ? '<nav class="toc"><b>목차</b>' + toc.map(function (t) { return '<a class="l' + (t.k + 1) + '" data-go="' + t.id + '">' + (t.no ? '<span class="no">' + t.no + "</span> " : "") + t.html.replace(/<a [^>]*>|<\/a>/g, "") + "</a>"; }).join("") + "</nav>" : "";
      var up = !!j.canEdit;   // 대표 이미지 올리기: 편집 권한에게만(쓰기 숨김 WRITE_ON과 따로)
      var leadHtml = r.lead ? '<figure class="lead"' + (up ? ' data-up="' + d.id + '"' : "") + '><img alt="" src="' + esc(r.lead.src) + '">' + (r.lead.cap ? "<figcaption>" + r.lead.cap + "</figcaption>" : "") + (up ? upBtn(true) : "") + "</figure>"
        : up ? '<figure class="lead empty" data-up="' + d.id + '"><div class="ph">대표 이미지가 없어요<span>사진을 끌어다 놓거나 아래 버튼으로</span></div>' + upBtn(false) + "</figure>" : "";
      S.leadCap = r.lead ? String(r.lead.cap || "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&") : "";
      main.innerHTML = '<article class="doc">' +
        "<h1>" + (d.icon ? esc(d.icon) + " " : "") + esc(d.title) + lock(d) + "</h1>" +
        '<p class="meta">최종 수정 ' + esc(fmtDate(j.base || d.edited)) + (d.status && d.status !== "시행 중" ? " · " + esc(d.status) : "") +
        (j.canEdit && WRITE_ON ? ' · <a href="#/e/' + d.id + '">수정</a>' : "") + "</p>" +
        (cats.length ? '<p class="cats"><span>분류</span>' + cats.join("") + "</p>" : "") +
        (tocHtml || leadHtml ? '<div class="dtop' + (tocHtml && leadHtml ? " two" : "") + '">' + leadHtml + tocHtml + "</div>" : "") +
        '<div class="body">' + (r.html || note("아직 내용이 없어요.")) + "</div></article>";
      // 본문 제목 앞에도 같은 번호
      toc.forEach(function (t) { var el = $(t.id); if (t.no && el && /^H\d$/.test(el.tagName)) el.insertAdjacentHTML("afterbegin", '<span class="hno">' + t.no + "</span> "); });
    }).catch(function (e) {
      main.innerHTML = '<article class="doc">' + note(e.kind === "not_found" ? (S.user ? "문서를 찾을 수 없거나 볼 권한이 없어요." : "문서를 찾을 수 없어요. 로그인하면 보이는 문서일 수 있어요.") : e.message, "bad") + "</article>";
    });
  }
  // ── 대표 이미지 올리기(편집 권한만) ───────────────────────────
  // 고른 사진을 3:4로 자르고(끌어서 위치 조정) 최대 900×1200 JPEG로 줄여 서버로 보냄 → 서버가 Notion 대표 이미지 블록을 바꿈
  function upBtn(has) { return '<label class="up-btn">' + (has ? "이미지 바꾸기" : "이미지 올리기") + '<input type="file" accept="image/*" hidden></label>'; }
  function toast(msg) {
    var t = $("toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(toast.k); toast.k = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }
  function openCrop(file, fig) {
    if (!file || !/^image\//.test(file.type)) { toast("사진 파일만 올릴 수 있어요"); return; }
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var W = im.naturalWidth, H = im.naturalHeight, ox = 0.5, oy = 0.5;   // 0~1: 자를 위치(가운데부터)
      var pane = document.createElement("div"); pane.className = "crop";
      pane.innerHTML = '<div class="crop-in"><b>대표 이미지</b>' +
        '<div class="crop-f"><img alt="" src="' + url + '"></div>' +
        '<p class="dim">사진을 끌어서 보일 부분을 맞춰 주세요</p>' +
        '<input id="crop-cap" maxlength="300" placeholder="설명(선택)">' +
        '<p class="crop-msg"></p><div class="crop-b"><button class="btn ghost" data-x>취소</button><button class="btn go" data-ok>올리기</button></div></div>';
      document.body.appendChild(pane);
      var box = pane.querySelector(".crop-f"), pic = box.querySelector("img"), cap = $("crop-cap"), msg = pane.querySelector(".crop-msg");
      cap.value = S.leadCap || "";
      function place() {
        var bw = box.clientWidth, bh = box.clientHeight, k = Math.max(bw / W, bh / H), w = W * k, h = H * k;
        pic.style.width = w + "px"; pic.style.height = h + "px";
        pic.style.left = -(w - bw) * ox + "px"; pic.style.top = -(h - bh) * oy + "px";
      }
      place(); window.addEventListener("resize", place);
      var drag = null;
      box.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, ox: ox, oy: oy }; box.setPointerCapture(e.pointerId); e.preventDefault(); });
      box.addEventListener("pointermove", function (e) {
        if (!drag) return;
        var bw = box.clientWidth, bh = box.clientHeight, k = Math.max(bw / W, bh / H), ex = W * k - bw, ey = H * k - bh;
        if (ex > 1) ox = Math.min(1, Math.max(0, drag.ox - (e.clientX - drag.x) / ex));
        if (ey > 1) oy = Math.min(1, Math.max(0, drag.oy - (e.clientY - drag.y) / ey));
        place();
      });
      box.addEventListener("pointerup", function () { drag = null; });
      function close() { window.removeEventListener("resize", place); pane.remove(); URL.revokeObjectURL(url); }
      pane.querySelector("[data-x]").onclick = close;
      pane.querySelector("[data-ok]").onclick = function () {
        var ok = this;
        var cw = Math.min(W, H * 3 / 4), ch = cw * 4 / 3, sx = (W - cw) * ox, sy = (H - ch) * oy;
        var ow = Math.round(Math.min(900, cw)), oh = Math.round(ow * 4 / 3), cv = document.createElement("canvas");
        cv.width = ow; cv.height = oh; var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, ow, oh);
        g.drawImage(im, sx, sy, cw, ch, 0, 0, ow, oh);
        var data = cv.toDataURL("image/jpeg", 0.85), id = fig.getAttribute("data-up"), c = cap.value.trim();
        ok.disabled = true; ok.textContent = "올리는 중…"; msg.textContent = "";
        api("lead", { id: id, data: data.split(",")[1], cap: c }).then(function () {
          delete S.docCache[id]; S.leadCap = c; close();
          fig.classList.remove("empty", "broken");
          fig.innerHTML = '<img alt="" src="' + data + '">' + (c ? "<figcaption>" + esc(c) + "</figcaption>" : "") + upBtn(true);
          var top = fig.parentNode; if (top && top.querySelector(".toc")) top.classList.add("two");
          toast("올렸어요");
        }).catch(function (e) {
          ok.disabled = false; ok.textContent = "다시 올리기";
          msg.textContent = e.kind === "forbidden" ? "이 계정에는 편집 권한이 없어요." : e.kind === "not_found" ? "문서를 찾지 못했어요. 새로 고친 뒤 다시 해 주세요." : (e.message || "올리지 못했어요. 잠시 뒤 다시 해 주세요.");
        });
      };
    };
    im.onerror = function () { URL.revokeObjectURL(url); toast("이 사진은 열 수 없어요. 다른 사진으로 해 주세요"); };
    im.src = url;
  }
  main.addEventListener("change", function (e) {
    var inp = e.target; if (!inp.matches || !inp.matches(".up-btn input")) return;
    var fig = inp.closest("[data-up]"); if (fig && inp.files[0]) openCrop(inp.files[0], fig); inp.value = "";
  });
  main.addEventListener("dragover", function (e) { var f = e.target.closest && e.target.closest("[data-up]"); if (f) { e.preventDefault(); f.classList.add("over"); } });
  main.addEventListener("dragleave", function (e) { var f = e.target.closest && e.target.closest("[data-up]"); if (f) f.classList.remove("over"); });
  main.addEventListener("drop", function (e) {
    var f = e.target.closest && e.target.closest("[data-up]"); if (!f) return;
    e.preventDefault(); f.classList.remove("over"); if (e.dataTransfer.files[0]) openCrop(e.dataTransfer.files[0], f);
  });
  // Notion 이미지 주소는 1시간이면 만료됨 → 깨지면 본문을 한 번 새로 받아 주소만 바꿔 끼움
  var imgRetry = {};
  main.addEventListener("error", function (e) {
    var img = e.target; if (!img || img.tagName !== "IMG") return;
    var m = /^#\/d\/(\w+)/.exec(location.hash), id = m && m[1], key = img.src.split("?")[0];
    if (!id || imgRetry[id + key]) { img.closest("figure") && img.closest("figure").classList.add("broken"); return; }
    imgRetry[id + key] = 1; delete S.docCache[id];
    fetchDoc(id, true).then(function (j) {
      var u = (String(j.md).match(/https:\/\/[^\s"')]+/g) || []).filter(function (x) { return x.split("?")[0] === key; })[0];
      if (u) img.src = u.replace(/&amp;/g, "&"); else img.closest("figure") && img.closest("figure").classList.add("broken");
    }).catch(function () {});
  }, true);
  // 목차를 누르면 그 자리로(접힌 토글이면 펼침)
  main.addEventListener("click", function (e) {
    var a = e.target.closest("[data-go]"); if (!a) return;
    var el = $(a.getAttribute("data-go")); if (!el) return;
    for (var p = el; p && p !== main; p = p.parentNode) if (p.tagName === "DETAILS") p.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // ── 바뀐 줄만 추려 보내기 ───────────────────────────────────────
  // Notion에는 '이 글자를 저 글자로' 방식으로 보냄. 손대지 않은 줄(이미지·Notion 전용 블록)은 보내지 않아 그대로 남음
  function diffUpdates(oldText, newText) {
    var a = oldText.split("\n"), b = newText.split("\n"), n = a.length, m = b.length, pre = 0, suf = 0;
    while (pre < n && pre < m && a[pre] === b[pre]) pre++;
    while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
    var A = a.slice(pre, n - suf), B = b.slice(pre, m - suf), hunks = [];
    if (!A.length && !B.length) return [];
    if (A.length * B.length > 4e6) hunks.push({ os: pre, oe: n - suf, ins: B });
    else {
      var w = B.length + 1, L = new Uint16Array((A.length + 1) * w), i, j;
      for (i = A.length - 1; i >= 0; i--) for (j = B.length - 1; j >= 0; j--) L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      i = 0; j = 0; var cur = null;
      while (i < A.length || j < B.length) {
        if (i < A.length && j < B.length && A[i] === B[j]) { cur = null; i++; j++; continue; }
        if (!cur) { cur = { os: pre + i, oe: pre + i, ins: [] }; hunks.push(cur); }
        if (j < B.length && (i >= A.length || L[i * w + j + 1] >= L[(i + 1) * w + j])) cur.ins.push(B[j++]); else { cur.oe = pre + (++i); }
      }
    }
    function count(str) { var c = 0, p = -1; while ((p = oldText.indexOf(str, p + 1)) >= 0) c++; return c; }
    // 찾을 글자가 문서에서 딱 한 곳만 가리키도록 앞뒤 줄을 조금씩 붙임
    function widen(h) {
      var s = h.os, e = h.oe, flip = true;
      for (var guard = 0; guard < 4000; guard++) {
        var str = a.slice(s, e).join("\n");
        // 줄을 통째로 지울 때는 이웃 줄을 하나 끼워야 줄바꿈까지 지워짐
        var left = h.ins.length + (h.os - s) + (e - h.oe);
        if (str.trim() !== "" && count(str) === 1 && (left > 0 || (s === 0 && e === n))) break;
        if (s === 0 && e === n) return null;
        if ((flip && s > 0) || e === n) s--; else e++;
        flip = !flip;
      }
      return { s: s, e: e, os: h.os, oe: h.oe, ins: h.ins };
    }
    var wide = [];
    for (var k = 0; k < hunks.length; k++) { var x = widen(hunks[k]); if (!x) return null; wide.push(x); }
    // 넓힌 범위가 서로 겹치면 하나로 합쳐 다시 넓힘
    for (var again = true; again;) {
      again = false;
      for (k = 0; k + 1 < wide.length; k++) {
        var p = wide[k], r = wide[k + 1];
        if (r.s <= p.e) {
          var merged = widen({ os: p.os, oe: r.oe, ins: p.ins.concat(a.slice(p.oe, r.os), r.ins) });
          if (!merged) return null;
          wide.splice(k, 2, merged); again = true; break;
        }
      }
    }
    return wide.map(function (h) { return { old_str: a.slice(h.s, h.e).join("\n"), new_str: a.slice(h.s, h.os).concat(h.ins, a.slice(h.oe, h.e)).join("\n") }; });
  }

  // ── 화면: 쓰기·수정 ────────────────────────────────────────────
  var TOOLS = [
    ["제목", "\n## ", "", "제목"], ["굵게", "**", "**", "굵은 글자"], ["목록", "\n- ", "", "항목"], ["번호", "\n1. ", "", "항목"],
    ["토글", "\n<toggle heading=\"h2\">\n", "\n\n내용\n</toggle>\n", "접히는 제목"], ["콜아웃", "\n<callout icon=\"💡\" color=\"gray_bg\">\n", "\n</callout>\n", "강조할 한마디"],
    ["표", "\n| 항목 | 내용 |\n| --- | --- |\n| ", " |  |\n", "칸"], ["링크", "[", "](https://)", "글자"], ["이미지", "\n![", "](https://이미지-주소)\n", "설명"],
    ["줄바꿈", "<br />", "", ""], ["구분선", "\n\n---\n\n", "", ""]
  ];
  function field(label, html) { return '<label class="f"><span>' + label + "</span>" + html + "</label>"; }
  function selectBox(id, list, val) {
    var opts = list.slice(); if (val && opts.indexOf(val) < 0) opts.unshift(val);
    return '<select id="' + id + '">' + ['<option value="">선택 안 함</option>'].concat(opts.map(function (o) { return '<option' + (o === val ? " selected" : "") + ">" + esc(o) + "</option>"; })).join("") + "</select>";
  }
  function viewEdit(id) {
    setMode("page"); q.value = ""; title(id ? "수정" : "새 문서");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    if (!WRITE_ON) { location.hash = id ? "#/d/" + id : "#/"; return; }
    if (!canEdit()) { main.innerHTML = note(S.user ? "이 계정에는 쓰기 권한이 없어요." : "로그인한 뒤에 쓸 수 있어요.", "bad"); return; }
    main.innerHTML = note("불러오는 중…");
    var jobs = [S.opts ? Promise.resolve() : api("meta").then(function (j) { S.opts = j.options; }), id ? fetchDoc(id, true) : Promise.resolve(null)];
    Promise.all(jobs).then(function (res) {
      var j = res[1], d = j ? j.doc : { title: "", alias: "", kind: "", scope: "내부", status: "시행 중" }, md0 = j ? j.md : "", O = S.opts || {};
      main.innerHTML = '<form class="ed" id="ed" autocomplete="off">' +
        '<h1 class="rt">' + (id ? "문서 수정" : "새 문서") + "</h1>" +
        (j && j.external ? '<p class="hint">이 문서의 본문은 Notion의 다른 자리에 있어요. 여기서 고치면 그 문서가 바뀝니다.</p>' : "") +
        field("문서 이름", '<input id="e-title" maxlength="200" value="' + esc(d.title) + '" required>') +
        field("다른 이름(검색용)", '<input id="e-alias" maxlength="500" placeholder="현장에서 부르는 말을 쉼표로" value="' + esc(d.alias) + '">') +
        '<div class="f-row">' + field("종류", selectBox("e-kind", O.kind || [], d.kind)) +
        field("공개 범위", selectBox("e-scope", ["공개", "내부"], d.scope)) + field("상태", selectBox("e-status", O.status || ["시행 중", "종료"], d.status)) + "</div>" +
        '<p class="hint">종류는 문장의 주어로 고릅니다. 제품 = 물건·공간·수업 / 응대 = 구성원이 고객님에게 / 조직 = 회사·구성원이 구성원에게</p>' +
        '<div class="tabs"><button type="button" class="tab on" data-tab="w">쓰기</button><button type="button" class="tab" data-tab="p">미리보기</button></div>' +
        '<div class="tools" id="tools">' + TOOLS.map(function (t, i) { return '<button type="button" data-tool="' + i + '">' + t[0] + "</button>"; }).join("") + "</div>" +
        '<textarea id="e-md" spellcheck="false" placeholder="내용을 적어 주세요">' + esc(md0) + "</textarea>" +
        '<div class="body pv" id="e-pv" hidden></div>' +
        '<p class="msg" id="e-msg"></p>' +
        '<div class="acts"><button class="btn" id="e-save">저장</button><a class="btn ghost" href="' + (id ? "#/d/" + id : "#/") + '">취소</a>' + (id ? '<button type="button" class="btn danger" id="e-del">삭제</button>' : "") + "</div></form>";
      var ta = $("e-md"), pv = $("e-pv"), msg = $("e-msg");
      $("tools").addEventListener("click", function (e) {
        var b = e.target.closest("[data-tool]"); if (!b) return;
        var t = TOOLS[+b.getAttribute("data-tool")], s = ta.selectionStart, en = ta.selectionEnd, mid = ta.value.slice(s, en) || t[3];
        ta.value = ta.value.slice(0, s) + t[1] + mid + t[2] + ta.value.slice(en);
        ta.focus(); ta.selectionStart = s + t[1].length; ta.selectionEnd = s + t[1].length + mid.length;
      });
      main.querySelector(".tabs").addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]"); if (!b) return;
        var isP = b.getAttribute("data-tab") === "p";
        [].forEach.call(main.querySelectorAll(".tab"), function (x) { x.classList.toggle("on", x === b); });
        if (isP) pv.innerHTML = NFM.toHtml(ta.value, NOPT).html || note("내용이 없어요.");
        pv.hidden = !isP; ta.hidden = isP; $("tools").hidden = isP;
      });
      function busy(on, text) { $("e-save").disabled = on; msg.className = "msg"; msg.textContent = text || ""; }
      $("ed").addEventListener("submit", function (e) {
        e.preventDefault();
        var props = { title: $("e-title").value.trim(), alias: $("e-alias").value.trim(), kind: $("e-kind").value, scope: $("e-scope").value, status: $("e-status").value };
        if (!props.title) { $("e-title").focus(); return; }
        var md = ta.value.replace(/\r\n?/g, "\n"), req;
        if (!id) req = api("create", { props: props, md: md });
        else {
          var body = { id: id, base: j.base, props: props };
          if (md !== md0) { var ups = md0.trim() === "" ? null : diffUpdates(md0, md); if (ups && ups.length) body.updates = ups; else if (ups === null) body.full = md; }
          req = api("save", body);
        }
        busy(true, "저장하는 중…");
        req.then(function (r) {
          delete S.docCache[r.id];
          return loadList().then(function () { location.hash = "#/d/" + r.id; });
        }).catch(function (err) { busy(false); msg.className = "msg bad"; msg.textContent = err.message; });
      });
      if (id) $("e-del").addEventListener("click", function () {
        if (!window.confirm("'" + d.title + "' 문서를 삭제할까요?\nNotion 휴지통으로 가며, 30일 안에는 Notion에서 되살릴 수 있어요.")) return;
        busy(true, "삭제하는 중…");
        api("trash", { id: id }).then(function () { delete S.docCache[id]; return loadList(); }).then(function () { location.hash = "#/"; })
          .catch(function (err) { busy(false); msg.className = "msg bad"; msg.textContent = err.message; });
      });
    }).catch(function (e) { main.innerHTML = note(e.message, "bad"); });
  }

  // ── 로그인 ─────────────────────────────────────────────────────
  var ub = $("user"), panel = $("login");
  function drawUser() {
    // 로그인하면 이름 대신 사람 모양 아이콘(단 쌤 12/1). 이름은 마우스를 올리면 보임
    if (S.user) {
      var nm = S.user.name || S.user.email.split("@")[0];
      ub.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
      ub.title = nm; ub.setAttribute("aria-label", nm + " (로그인됨)");
    } else { ub.textContent = "로그인"; ub.title = ""; ub.setAttribute("aria-label", "로그인"); }
    ub.classList.toggle("in", !!S.user);
  }
  function inApp() { return /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent); }
  function openPanel() {
    panel.hidden = false;
    var box = $("login-b");
    if (S.user) {
      var roleText = S.user.level >= 3 ? "편집" : S.user.level === 2 ? "회사 계정(내부 문서까지)" : S.user.level === 1 ? "관계자 열람" : "회사 계정이 아니에요(공개 문서만)";
      box.innerHTML = "<p><b>" + esc(S.user.name || "") + "</b><br>" + esc(S.user.email) + '<br><span class="dim">' + roleText + '</span></p><button class="btn ghost" id="out">로그아웃</button>';
      $("out").onclick = function () { S.t = ""; store("tbw_t", null); S.docCache = {}; panel.hidden = true; loadList().then(route); };
      return;
    }
    if (inApp()) {
      var kakao = /KAKAOTALK/i.test(navigator.userAgent);
      box.innerHTML = "<p>이 화면에서는 구글 로그인이 막혀 있어요.<br>Safari나 Chrome에서 열어 주세요.</p>" +
        (kakao ? '<a class="btn" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">다른 브라우저로 열기</a>' : "") +
        '<button class="btn ghost" id="copy">주소 복사</button>';
      $("copy").onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(location.href) : Promise.reject()).then(function () { $("copy").textContent = "복사했어요"; }).catch(function () { window.prompt("주소를 복사해 주세요", location.href); }); };
      return;
    }
    if (!S.cfg.clientId) { box.innerHTML = "<p>로그인은 준비 중이에요.</p>"; return; }
    box.innerHTML = '<p>내부 문서는 회사 계정(@butfitseoul.com)으로 로그인하면 보여요.</p><div id="gbtn"></div><p class="msg" id="l-msg"></p>';
    gsi().then(function () {
      google.accounts.id.initialize({ client_id: S.cfg.clientId, callback: function (r) {
        $("l-msg").textContent = "확인하는 중…";
        api("login", { idToken: r.credential }).then(function (j) {
          S.t = j.t; store("tbw_t", j.t); S.docCache = {}; panel.hidden = true;
          return loadList().then(route);
        }).catch(function (e) { $("l-msg").className = "msg bad"; $("l-msg").textContent = e.message; });
      } });
      google.accounts.id.renderButton($("gbtn"), { theme: "filled_black", size: "large", shape: "pill", text: "signin_with", locale: "ko" });
    }).catch(function () { box.innerHTML = "<p>구글 로그인 화면을 불러오지 못했어요.</p>"; });
  }
  var gsiP = null;
  function gsi() {
    return gsiP || (gsiP = new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }));
  }
  ub.addEventListener("click", function () { if (panel.hidden) openPanel(); else panel.hidden = true; });
  document.addEventListener("click", function (e) { if (!panel.hidden && !e.target.closest("#login") && e.target !== ub) panel.hidden = true; });

  // ── 길 찾기(주소의 # 뒤) ───────────────────────────────────────
  function route() {
    var h = location.hash.replace(/^#\/?/, ""), p = h.split("/");
    dd.style.display = "none";
    if (p[0] === "d" && p[1]) viewDoc(p[1]);
    else if (p[0] === "s" && p[1]) viewResults(decodeURIComponent(p.slice(1).join("/")));
    else if (p[0] === "p" && p[1]) viewPos(decodeURIComponent(p[1]));
    else if (p[0] === "k" && p[1]) viewKind(decodeURIComponent(p[1]));
    else if (p[0] === "e" && p[1]) viewEdit(p[1]);
    else if (p[0] === "new") viewEdit("");
    else if (p[0] === "misses") viewMisses();
    else viewHome();
  }
  window.addEventListener("hashchange", route);

  // 시작: 기기에 남은 공개 목록으로 먼저 그리고, 서버 목록이 오면 바꿈
  try { S.docs = JSON.parse(store("tbw_docs") || "[]"); } catch (e) {}
  drawUser(); route();
  // 목록이 오기 전에 검색창에 입력하던 글자·커서는 다시 그린 뒤에도 그대로 둠
  loadList().then(function () {
    var h = location.hash, typing = document.activeElement === q, v = q.value, a0 = q.selectionStart, a1 = q.selectionEnd;
    if (!/^#\/d\//.test(h)) route();
    if (v && q.value !== v) { q.value = v; if (typing) { q.focus(); try { q.setSelectionRange(a0, a1); } catch (e) {} } }
    if (typing) suggest();
  })
    .catch(function () { S.ready = true; if (!S.docs.length) main.insertAdjacentHTML("beforeend", note("목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.", "bad")); });

  window.TBW = { diffUpdates: diffUpdates, search: search, S: S, drawCards: drawCards };
})();
