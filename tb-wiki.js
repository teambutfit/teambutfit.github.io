// TB WIKI 검색 동작(tb-wiki.html·wiki.html이 불러 씀). 화면(CSS·검색창)은 html 쪽에 있음
(function () {
  var VER = "v10 (12/1)";
  // 검색 목록 예비본(Apps Script가 응답하지 않을 때만 씀). 평소에는 아래 WIKI_API가 Notion '위키 문서' 표를 읽어 줌
  var DOCS = [
    ["관리 매뉴얼 - TB 셀레브레이션 배지", "배지 핀 원형 핀 100회 배지 재고", "관리 매뉴얼", "4286c4cd1aa2812d9c8df3ad6c9f6031"],
    ["응대 매뉴얼 - TB 셀레브레이션 진행", "셀레브 축하 셀레브레이션 회차 축하 촬영", "응대 매뉴얼", "4296c4cd1aa281c78bd1e2a8f327f81c"],
    ["관리 매뉴얼 - TB 셀레브레이션 폼보드", "폼보드 판넬 회차 보드 촬영 보드", "관리 매뉴얼", "4296c4cd1aa281c3a82ce0069589f972"],
    ["팀버핏 이용 약관", "약관 환불 양도 홀드", "정책", "41e6c4cd1aa28021885bd9377a0c051d"],
    ["팀버핏 VM", "VM 포스터 POSM 사인물 게시물", "관리 매뉴얼", "2a26c4cd1aa280679316fee79cb66493"],
    ["TB 경영자 진급 과정", "진급 경영자 과정 승진", "정책", "0396c4cd1aa283fa952181efb3136faa"],
    ["TEAMBUTFIT Music", "음악 플레이리스트 선곡 스포티파이", "정책", "1ec6c4cd1aa280af833fc9c932e8f84c"]
  ];
  var WIKI_API = "https://script.google.com/macros/s/AKfycbx1cyW3A7mH1uV_fGaE3WZkbq52VRRdGrIPuFqe-3uBCmKPVbwlBFIq7BICj6Yl-n4/exec";

  // ── 링크를 여는 방식 ──────────────────────────────────────────────
  // 어디서 보고 있나에 따라 다름(12/1 확인):
  //  · 브라우저의 Notion(크롬 등): 같은 탭 이동(_top)이 됨
  //  · Notion PC 앱(맥·윈도우): 같은 탭 이동을 앱이 막아 눌러도 반응이 없음 → 새 탭(_blank)으로 열어야 함
  //  · Notion 휴대폰 앱: MOBILE_MODE로 정함(아래)
  var UA = navigator.userAgent;
  var IS_PC_APP = /Electron/i.test(UA);
  var IS_TOUCH = window.matchMedia("(pointer: coarse)").matches;
  // 휴대폰 앱(12/1 단 쌤 아이폰에서 시험): 같은 탭 이동(1·2번)은 앱 속 브라우저 팝업으로 열림, 앱 주소 notion://(3·4·7번)은 무응답.
  // 남는 길 = go.html 징검다리(5번): 팝업이 뜨고 → 거기서 앱 주소로 넘겨 앱이 문서를 엶 → 팝업은 ✕로 닫음
  var MOBILE_MODE = "go";

  function full(v) { return /^https?:/.test(v) ? v : "https://www.notion.so/" + v; }
  function isNotion(u) { return /^https:\/\/([a-z0-9-]+\.)?notion\.(so|com|site)\//i.test(u); }
  function pageId(u) { var m = u.split(/[?#]/)[0].match(/[0-9a-f]{32}/gi); return m ? m[m.length - 1] : ""; }
  // 방식 이름 → [주소, target]
  function link(v, mode) {
    var u = full(v), id = isNotion(u) ? pageId(u) : "";
    if (!id) return [u, mode === "top" ? "_top" : "_blank"];          // Notion 문서가 아니면(구글 시트 등) 주소 그대로
    if (mode === "top") return [u, "_top"];
    if (mode === "top-app") return ["https://app.notion.com/p/" + id, "_top"];
    if (mode === "deep-top") return ["notion://www.notion.so/" + id, "_top"];
    if (mode === "deep") return ["notion://www.notion.so/" + id, "_blank"];
    if (mode === "deep-frame") return ["notion://www.notion.so/" + id, "_blank"];   // 누르면 아래 클릭 처리에서 가로채, 보이지 않는 안쪽 틀로 앱 주소를 엶
    if (mode === "top-js") return ["https://app.notion.com/p/" + id, "_blank"];   // 누르면 아래 클릭 처리에서 가로채 직접 이동을 시도
    if (mode === "go") return ["go.html#u=" + encodeURIComponent(u), "_blank"];
    return [u, "_blank"];
  }
  // 단독(브라우저에서 바로 연 경우): 그냥 링크(같은 탭). 휴대폰 Safari·Chrome에서는 이 링크를 누르면 Notion 앱이 바로 그 문서를 엶(앱이 없으면 웹으로)
  var EMBEDDED = window.self !== window.top;
  function modeNow() { return !EMBEDDED ? "top" : IS_PC_APP ? "blank" : IS_TOUCH ? MOBILE_MODE : "top"; }

  // ── 검색 ─────────────────────────────────────────────────────────
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  function cho(s) { var r = ""; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i) - 44032; r += (c >= 0 && c < 11172) ? CHO[Math.floor(c / 588)] : s[i]; } return r; }
  function norm(s) { return s.replace(/\s+/g, "").toLowerCase(); }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var q = document.getElementById("q"), dd = document.getElementById("dd"), sel = -1;
  function row(title, kind, l) {
    return '<a class="it" role="option" target="' + l[1] + '" rel="noopener" href="' + esc(l[0]) + '"><span>' + esc(title) + '</span><span class="k">' + esc(kind) + '</span></a>';
  }

  // 시험 화면: 검색창에 test(또는 테스트)를 넣으면, 같은 문서를 여러 방식으로 여는 줄이 나옴. 어느 방식이 그 기기에서 되는지 가려내는 용도
  var TESTS = [["top", "1번"], ["top-app", "2번"], ["deep-top", "3번"], ["deep", "4번"], ["go", "5번"], ["blank", "6번"], ["deep-frame", "7번"], ["top-js", "8번"]];
  // test만 넣으면 전부, test3처럼 번호를 붙이면 그 줄만 나옴(목록이 안 보여도 엔터·검색 키로 그 방식을 바로 시험)
  function renderTest(n) {
    var doc = DOCS[0], list = n ? TESTS.filter(function (t) { return t[1] === n + "번"; }) : TESTS;
    dd.innerHTML = list.map(function (t) { return row(t[1] + " 눌러 보기", t[0], link(doc[3], t[0])); }).join("") +
      '<div class="info">' + esc(VER + " · 지금 방식 " + modeNow() + " · " + (IS_TOUCH ? "터치" : "마우스") + " · " + (window.self !== window.top ? "임베드" : "단독") + " · " + UA) + '</div>';
    dd.style.display = "block";
  }

  function render() {
    var k = norm(q.value); sel = -1;
    if (!k) { dd.style.display = "none"; dd.innerHTML = ""; return; }
    // size(또는 크기): 이 칸의 실제 크기를 검색창 안에 적음(휴대폰에서 목록이 잘려 안 보이는지 확인용)
    if (k === "size" || k === "크기") { q.value = VER + " · 폭 " + window.innerWidth + " · 높이 " + window.innerHeight + (IS_TOUCH ? " · 터치" : " · 마우스"); dd.style.display = "none"; return; }
    var tm = k.match(/^(?:test|테스트)([1-9]?)$/);
    if (tm) { renderTest(tm[1]); return; }
    var onlyCho = /^[ㄱ-ㅎ]+$/.test(k), hits = [];
    DOCS.forEach(function (d) {
      var t = norm(d[0]), a = norm(d[1]);
      var score = onlyCho ? (cho(t).indexOf(k) >= 0 ? 2 : cho(a).indexOf(k) >= 0 ? 1 : 0)
                          : (t.indexOf(k) >= 0 ? 2 : a.indexOf(k) >= 0 ? 1 : 0);
      if (score) hits.push([score, d]);
    });
    hits.sort(function (x, y) { return y[0] - x[0]; });
    hits = hits.slice(0, 6);
    var m = modeNow();
    dd.innerHTML = hits.length ? hits.map(function (h) { return row(h[1][0], h[1][2], link(h[1][3], m)); }).join("")
                               : '<div class="em">찾는 문서가 없어요</div>';
    dd.style.display = "block";
  }
  // 진단(8번): 맨 위 창을 스크립트로 옮겨 보고 결과를 회색 글자로 남김
  dd.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest(".it") : null;
    var kind = a ? a.querySelector(".k").textContent : "";
    if (kind === "deep-frame") {
      e.preventDefault();
      var f = document.createElement("iframe"); f.style.display = "none"; f.src = a.getAttribute("href"); document.body.appendChild(f);
      return;
    }
    if (kind !== "top-js") return;
    e.preventDefault();
    var msg, act = navigator.userActivation ? (navigator.userActivation.isActive ? "사용자 동작 인정됨" : "사용자 동작 인정 안 됨") : "?";
    try { window.top.location.href = a.getAttribute("href"); msg = "오류 없음(이동 요청은 나감)"; }
    catch (err) { msg = "막힘: " + (err && err.message ? err.message : err); }
    var info = dd.querySelector(".info"); if (info) info.textContent = "8번 결과 · " + act + " · " + msg + " · 상위 " + (location.ancestorOrigins ? Array.prototype.join.call(location.ancestorOrigins, ",") : "?");
  });
  function mark() { var a = dd.querySelectorAll(".it"); a.forEach(function (el, i) { el.classList.toggle("on", i === sel); }); }

  if (WIKI_API) {
    fetch(WIKI_API).then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.docs && j.docs.length) { DOCS = j.docs; if (q.value) render(); } })
      .catch(function () {});
  }
  q.addEventListener("input", render);
  q.addEventListener("keydown", function (e) {
    var a = dd.querySelectorAll(".it"); if (!a.length) return;
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, a.length - 1); mark(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); mark(); e.preventDefault(); }
    else if (e.key === "Enter") { (a[sel >= 0 ? sel : 0]).click(); e.preventDefault(); }
  });
  if (q.value) render();
})();
