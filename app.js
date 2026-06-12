(function () {
  const rootEl = document.getElementById("root");
  if (!window.React || !window.ReactDOM) {
    rootEl.textContent = "앱 파일을 불러오지 못했습니다. 인터넷 연결을 확인해주세요.";
    return;
  }

  const { useEffect, useMemo, useState } = React;
  const h = React.createElement;
  const ADMIN_ID = "0608";
  const ADMIN_PASSWORD = "0608";
  const CATEGORIES = ["커피", "라떼", "에이드", "아이스티", "티", "주스", "스무디"];
  const config = window.CAFE_FIREBASE_CONFIG || {};
  let db = null;

  function App() {
    const [mode, setMode] = useState("gate");
    const [showLogin, setShowLogin] = useState(false);
    const [login, setLogin] = useState({ id: "", password: "" });
    const [loginError, setLoginError] = useState("");
    const [cafes, setCafes] = useState([]);
    const [reports, setReports] = useState([]);
    const [status, setStatus] = useState("Firebase 연결 중");
    const [category, setCategory] = useState("커피");
    const [query, setQuery] = useState("");
    const [selectedDrink, setSelectedDrink] = useState(null);
    const [reportTarget, setReportTarget] = useState(null);
    const [editTarget, setEditTarget] = useState(null);
    const [showInbox, setShowInbox] = useState(false);
    const [showManager, setShowManager] = useState(false);
    const [toast, setToast] = useState("");

    useEffect(() => {
      let cafeCallback = null;
      let reportCallback = null;
      let mounted = true;

      async function start() {
        const seed = await loadSeed();
        try {
          initFirebase();
          const cafesRef = db.ref("cafes");
          const snapshot = await withTimeout(cafesRef.get(), 5000);
          if (!snapshot.exists()) {
            await cafesRef.set(seed);
          }

          cafeCallback = cafesRef.on("value", (snap) => {
            if (!mounted) return;
            const data = snap.val() || seed;
            setCafes(normalizeCafes(data));
            setStatus("Firebase Realtime Database 연결됨");
          });

          reportCallback = db.ref("reports").on("value", (snap) => {
            if (!mounted) return;
            setReports(normalizeReports(snap.val()));
          });
        } catch (error) {
          console.error(error);
          if (!mounted) return;
          setCafes(normalizeCafes(seed));
          setStatus("Firebase 연결 실패: 기본 데이터 표시 중");
        }
      }

      start();
      return () => {
        mounted = false;
        if (db && cafeCallback) db.ref("cafes").off("value", cafeCallback);
        if (db && reportCallback) db.ref("reports").off("value", reportCallback);
      };
    }, []);

    useEffect(() => {
      if (!toast) return undefined;
      const timer = setTimeout(() => setToast(""), 2600);
      return () => clearTimeout(timer);
    }, [toast]);

    const drinkGroups = useMemo(() => collectDrinkGroups(cafes), [cafes]);
    const visibleDrinks = useMemo(() => {
      const q = compact(query);
      return drinkGroups.filter((drink) => {
        const categoryMatch = q ? true : drink.category === category;
        const searchMatch = q ? drink.key.includes(q) : true;
        return categoryMatch && searchMatch;
      });
    }, [drinkGroups, category, query]);

    const ranking = useMemo(() => {
      return selectedDrink ? buildRanking(cafes, selectedDrink.key) : [];
    }, [cafes, selectedDrink]);

    function enterAdmin(event) {
      event.preventDefault();
      if (login.id === ADMIN_ID && login.password === ADMIN_PASSWORD) {
        setMode("admin");
        setShowLogin(false);
        setLoginError("");
        setToast("관리자 화면으로 입장했습니다.");
      } else {
        setLoginError("아이디 또는 비밀번호가 올바르지 않습니다.");
      }
    }

    function chooseDrink(drink) {
      setSelectedDrink(drink);
      setShowInbox(false);
      setShowManager(false);
    }

    function openReportForDrink(drink) {
      const best = buildRanking(cafes, drink.key)[0];
      if (!best) {
        setToast("해당 음료 가격 정보가 없습니다.");
        return;
      }
      setReportTarget(best);
    }

    async function submitReport(event) {
      event.preventDefault();
      if (!reportTarget || !db) {
        setToast("제보 저장에 실패했습니다. 다시 시도해주세요.");
        return;
      }

      const form = new FormData(event.currentTarget);
      const actualPrice = Number(form.get("actualPrice"));
      const note = String(form.get("note") || "").trim();

      try {
        await db.ref("reports").push({
          cafeId: reportTarget.cafe.id,
          menuId: reportTarget.menu.id,
          cafeName: reportTarget.cafe.name,
          drinkName: reportTarget.menu.name,
          currentPrice: reportTarget.menu.price,
          actualPrice,
          note,
          createdAt: new Date().toISOString(),
          checked: false
        });
        setReportTarget(null);
        setToast("가격 오류 제보가 관리자에게 전송되었습니다.");
      } catch (error) {
        console.error(error);
        setToast("제보 저장에 실패했습니다. 다시 시도해주세요.");
      }
    }

    async function savePrice(event) {
      event.preventDefault();
      if (!editTarget || !db) {
        setToast("가격 수정에 실패했습니다.");
        return;
      }

      const price = Number(new FormData(event.currentTarget).get("price"));
      const date = today();
      try {
        await db.ref(`cafes/${editTarget.cafe.id}/menus/${editTarget.menu.id}`).update({ price, updatedAt: date });
        await db.ref(`cafes/${editTarget.cafe.id}`).update({ updatedAt: date });
        if (editTarget.reportId) {
          await db.ref(`reports/${editTarget.reportId}`).update({ checked: true });
        }
        setEditTarget(null);
        setToast("가격이 수정되었습니다.");
      } catch (error) {
        console.error(error);
        setToast("가격 수정에 실패했습니다.");
      }
    }

    async function markReportChecked(report) {
      if (!db) return;
      try {
        await db.ref(`reports/${report.id}`).update({ checked: true });
        setToast("제보 확인 완료 상태로 바꿨습니다.");
      } catch (error) {
        console.error(error);
        setToast("제보 상태 변경에 실패했습니다.");
      }
    }

    function editFromReport(report) {
      const cafe = cafes.find((item) => item.id === report.cafeId || item.name === report.cafeName);
      const menu = cafe && cafe.menus.find((item) => item.id === report.menuId || item.key === compact(report.drinkName));
      if (!cafe || !menu) {
        setToast("수정할 메뉴를 찾지 못했습니다.");
        return;
      }
      setEditTarget({ cafe, menu, suggestedPrice: report.actualPrice, reportId: report.id });
      setShowInbox(false);
    }

    if (mode === "gate") {
      return h(Gate, {
        showLogin,
        login,
        loginError,
        onUser: () => setMode("user"),
        onAdminClick: () => setShowLogin(true),
        onLoginChange: setLogin,
        onSubmit: enterAdmin
      });
    }

    const isAdmin = mode === "admin";
    return h(
      React.Fragment,
      null,
      h(Header, {
        mode,
        status,
        reportCount: reports.filter((item) => !item.checked).length,
        onHome: () => setMode("gate"),
        onReport: () => selectedDrink ? openReportForDrink(selectedDrink) : setToast("먹고 싶은 음료를 선택해주세요."),
        onInbox: () => {
          setShowInbox((value) => !value);
          setShowManager(false);
        },
        onManager: () => {
          setShowManager((value) => !value);
          setShowInbox(false);
        }
      }),
      h(
        "main",
        { className: "app" },
        h("section", { className: "hero" },
          h("div", null,
            h("p", { className: "eyebrow" }, "부경대 주변 카페 음료 최저가 비교"),
            h("h1", null, "부경 카페랭크"),
            h("p", null, "음료를 고르면 Firebase에서 불러온 카페 가격을 낮은 가격순으로 보여줍니다.")
          ),
          h("div", { className: "stats", "aria-live": "polite" },
            h("span", null, `${cafes.length}개 카페`),
            h("span", null, `${drinkGroups.length}개 음료`),
            h("span", null, status)
          )
        ),
        isAdmin && showInbox ? h(ReportInbox, { reports, onCheck: markReportChecked, onEdit: editFromReport }) : null,
        isAdmin && showManager ? h(AdminManager, { cafes, onToast: setToast, onEditPrice: setEditTarget }) : null,
        h("section", { className: "workspace", "aria-label": "카페 가격 비교" },
          h(DrinkPanel, {
            category,
            query,
            drinks: visibleDrinks,
            selectedDrink,
            isAdmin,
            onCategory: (next) => {
              setCategory(next);
              setQuery("");
            },
            onQuery: setQuery,
            onChoose: chooseDrink,
            onReport: openReportForDrink,
            onEditBest: (drink) => {
              const best = buildRanking(cafes, drink.key)[0];
              if (best) setEditTarget(best);
            }
          }),
          h(RankingPanel, {
            ranking,
            selectedDrink,
            isAdmin,
            onReport: setReportTarget,
            onEdit: setEditTarget
          })
        )
      ),
      reportTarget ? h(ReportModal, { target: reportTarget, onClose: () => setReportTarget(null), onSubmit: submitReport }) : null,
      editTarget ? h(EditModal, { target: editTarget, onClose: () => setEditTarget(null), onSubmit: savePrice }) : null,
      toast ? h("div", { className: "toast" }, toast) : null
    );
  }

  function Gate({ showLogin, login, loginError, onUser, onAdminClick, onLoginChange, onSubmit }) {
    return h("main", { className: "gate" },
      h("section", { className: "gate-card" },
        h("p", { className: "eyebrow" }, "부경대 주변 카페 음료 최저가 비교"),
        h("h1", null, "부경 카페랭크"),
        h("p", null, "사용자는 바로 입장하고, 관리자는 간단 로그인 후 가격과 제보를 관리합니다."),
        h("div", { className: "gate-actions" },
          h("button", { className: "primary", type: "button", onClick: onUser }, "사용자 입장"),
          h("button", { className: "secondary", type: "button", onClick: onAdminClick }, "관리자 입장")
        ),
        showLogin ? h("form", { className: "login-form", onSubmit },
          h("input", {
            value: login.id,
            onChange: (event) => onLoginChange({ ...login, id: event.target.value }),
            placeholder: "관리자 아이디",
            autoComplete: "username"
          }),
          h("input", {
            value: login.password,
            onChange: (event) => onLoginChange({ ...login, password: event.target.value }),
            placeholder: "비밀번호",
            type: "password",
            autoComplete: "current-password"
          }),
          loginError ? h("p", { className: "error" }, loginError) : null,
          h("button", { className: "primary", type: "submit" }, "로그인")
        ) : null
      )
    );
  }

  function Header({ mode, status, reportCount, onHome, onReport, onInbox, onManager }) {
    const isAdmin = mode === "admin";
    return h("header", { className: "topbar" },
      h("button", { className: "brand", type: "button", onClick: onHome },
        h("span", { className: "brand-mark", "aria-hidden": "true" }, "杯"),
        h("span", null, h("strong", null, "부경 카페랭크"), h("small", null, status))
      ),
      h("nav", { className: "top-actions", "aria-label": "주요 메뉴" },
        h("span", { className: "mode-pill" }, isAdmin ? "관리자" : "사용자"),
        h("button", { className: "secondary", type: "button", onClick: onReport }, "가격 오류 제보"),
        isAdmin ? h("button", { className: "secondary", type: "button", onClick: onInbox }, `제보 쪽지함 ${reportCount}`) : null,
        isAdmin ? h("button", { className: "secondary", type: "button", onClick: onManager }, "카페·메뉴 관리") : null,
        h("button", { className: "ghost", type: "button", onClick: onHome }, "처음으로")
      )
    );
  }

  function DrinkPanel({ category, query, drinks, selectedDrink, isAdmin, onCategory, onQuery, onChoose, onReport, onEditBest }) {
    return h("aside", { className: "panel selector" },
      h("div", { className: "section-head" },
        h("div", null, h("p", { className: "eyebrow" }, "음료 선택"), h("h2", null, "검색과 카테고리")),
        h("input", {
          value: query,
          onChange: (event) => onQuery(event.target.value),
          type: "search",
          placeholder: "예: 라떼, 레몬 에이드",
          "aria-label": "음료 검색"
        })
      ),
      h("div", { className: "tabs", role: "tablist", "aria-label": "음료 카테고리" },
        CATEGORIES.map((item) => h("button", {
          key: item,
          className: item === category && !query ? "tab active" : "tab",
          type: "button",
          onClick: () => onCategory(item)
        }, item))
      ),
      h("div", { className: "drink-list" },
        drinks.length ? drinks.map((drink) => h("article", {
          key: drink.key,
          className: selectedDrink && selectedDrink.key === drink.key ? "drink-card active" : "drink-card"
        },
          h("button", { type: "button", onClick: () => onChoose(drink) },
            h("strong", null, drink.name),
            h("span", null, `${drink.category} · 최저 ${money(drink.lowestPrice)}`)
          ),
          h("div", { className: "mini-actions" },
            h("button", { className: "ghost", type: "button", onClick: () => onReport(drink) }, "제보"),
            isAdmin ? h("button", { className: "ghost", type: "button", onClick: () => onEditBest(drink) }, "가격 수정") : null
          )
        )) : h("p", { className: "empty" }, "검색 결과가 없습니다.")
      )
    );
  }

  function RankingPanel({ ranking, selectedDrink, isAdmin, onReport, onEdit }) {
    return h("section", { className: "panel ranking-panel", "aria-live": "polite" },
      h("div", { className: "section-head" },
        h("div", null,
          h("p", { className: "eyebrow" }, "최저가 랭킹"),
          h("h2", null, selectedDrink ? selectedDrink.name : "먹고 싶은 음료를 선택해주세요.")
        ),
        selectedDrink ? h("span", { className: "count" }, `${ranking.length}곳`) : null
      ),
      !selectedDrink ? h("p", { className: "empty" }, "먹고 싶은 음료를 선택해주세요.") : null,
      selectedDrink && !ranking.length ? h("p", { className: "empty" }, "해당 음료 가격 정보가 없습니다.") : null,
      h("div", { className: "ranking-list" },
        ranking.map((item, index) => h("article", { className: "rank-card", key: `${item.cafe.id}-${item.menu.id}` },
          h("div", { className: "rank-no" }, index + 1),
          h("div", { className: "rank-main" },
            h("strong", null, item.cafe.name),
            h("span", null, item.menu.name),
            h("small", null, `${item.cafe.location} · ${distanceText(item.cafe)} · 최근 수정 ${shortDate(item.menu.updatedAt || item.cafe.updatedAt)}`)
          ),
          h("div", { className: "price" }, money(item.menu.price)),
          h("div", { className: "card-actions" },
            h("button", { className: "secondary", type: "button", onClick: () => onReport(item) }, "가격 오류 제보"),
            isAdmin ? h("button", { className: "primary", type: "button", onClick: () => onEdit(item) }, "가격 수정") : null
          )
        ))
      )
    );
  }

  function ReportModal({ target, onClose, onSubmit }) {
    return h("div", { className: "modal-backdrop" },
      h("section", { className: "modal", role: "dialog", "aria-modal": "true", "aria-label": "가격 오류 제보" },
        h("div", { className: "section-head" },
          h("div", null, h("p", { className: "eyebrow" }, "가격 오류 제보"), h("h2", null, target.cafe.name)),
          h("button", { className: "ghost", type: "button", onClick: onClose }, "닫기")
        ),
        h("form", { className: "form-grid", onSubmit },
          h(ReadOnlyField, { label: "카페명", value: target.cafe.name }),
          h(ReadOnlyField, { label: "음료명", value: target.menu.name }),
          h(ReadOnlyField, { label: "현재 앱 가격", value: money(target.menu.price) }),
          h("label", null, "실제 가격", h("input", { name: "actualPrice", type: "number", min: "0", max: "20000", step: "100", required: true, defaultValue: target.menu.price })),
          h("label", { className: "full" }, "제보 내용", h("textarea", { name: "note", rows: 4, maxLength: 300, required: true, placeholder: "메뉴판 확인, 영수증 기준 등" })),
          h("div", { className: "form-actions full" }, h("button", { className: "primary", type: "submit" }, "제보 보내기"))
        )
      )
    );
  }

  function EditModal({ target, onClose, onSubmit }) {
    return h("div", { className: "modal-backdrop" },
      h("section", { className: "modal", role: "dialog", "aria-modal": "true", "aria-label": "가격 수정" },
        h("div", { className: "section-head" },
          h("div", null, h("p", { className: "eyebrow" }, "관리자 가격 수정"), h("h2", null, target.cafe.name)),
          h("button", { className: "ghost", type: "button", onClick: onClose }, "닫기")
        ),
        h("form", { className: "form-grid", onSubmit },
          h(ReadOnlyField, { label: "카페명", value: target.cafe.name }),
          h(ReadOnlyField, { label: "음료명", value: target.menu.name }),
          h(ReadOnlyField, { label: "기존 가격", value: money(target.menu.price) }),
          h("label", null, "새 가격", h("input", { name: "price", type: "number", min: "0", max: "20000", step: "100", required: true, defaultValue: target.suggestedPrice || target.menu.price })),
          h("div", { className: "form-actions full" }, h("button", { className: "primary", type: "submit" }, "수정 완료"))
        )
      )
    );
  }

  function ReadOnlyField({ label, value }) {
    return h("label", null, label, h("input", { value, readOnly: true }));
  }

  function ReportInbox({ reports, onCheck, onEdit }) {
    const sorted = [...reports].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return h("section", { className: "panel wide" },
      h("div", { className: "section-head" },
        h("div", null, h("p", { className: "eyebrow" }, "관리자"), h("h2", null, "제보 쪽지함")),
        h("span", { className: "count" }, `${sorted.length}건`)
      ),
      sorted.length ? h("div", { className: "report-list" },
        sorted.map((report) => h("article", { className: "report-card", key: report.id },
          h("div", null,
            h("strong", null, `${report.cafeName} · ${report.drinkName}`),
            h("p", null, `현재 ${money(report.currentPrice)} / 실제 ${money(report.actualPrice)}`),
            h("p", null, report.note || "제보 내용 없음"),
            h("small", null, `${formatDateTime(report.createdAt)} · ${report.checked ? "확인 완료" : "확인 전"}`)
          ),
          h("div", { className: "card-actions" },
            h("button", { className: "primary", type: "button", onClick: () => onEdit(report) }, "가격 수정"),
            h("button", { className: "secondary", type: "button", disabled: report.checked, onClick: () => onCheck(report) }, "제보 확인 완료")
          )
        ))
      ) : h("p", { className: "empty" }, "아직 도착한 가격 오류 제보가 없습니다.")
    );
  }

  function AdminManager({ cafes, onToast, onEditPrice }) {
    const [selectedCafeId, setSelectedCafeId] = useState("");
    const selectedCafe = cafes.find((cafe) => cafe.id === selectedCafeId) || cafes[0];

    useEffect(() => {
      if (!selectedCafeId && cafes[0]) setSelectedCafeId(cafes[0].id);
      if (selectedCafeId && !cafes.some((cafe) => cafe.id === selectedCafeId) && cafes[0]) setSelectedCafeId(cafes[0].id);
    }, [cafes, selectedCafeId]);

    async function addCafe(event) {
      event.preventDefault();
      if (!db) return onToast("카페 추가에 실패했습니다.");
      const form = new FormData(event.currentTarget);
      const id = `cafe_${Date.now()}`;
      try {
        await db.ref(`cafes/${id}`).set({
          name: form.get("name"),
          location: form.get("location"),
          distanceText: form.get("distanceText"),
          distanceMeters: Number(form.get("distanceMeters")),
          hours: form.get("hours"),
          tags: splitTags(form.get("tags")),
          updatedAt: today()
        });
        event.currentTarget.reset();
        setSelectedCafeId(id);
        onToast("카페가 추가되었습니다.");
      } catch (error) {
        console.error(error);
        onToast("카페 추가에 실패했습니다.");
      }
    }

    async function deleteCafe() {
      if (!selectedCafe || !db || !window.confirm(`${selectedCafe.name}을 삭제할까요?`)) return;
      try {
        await db.ref(`cafes/${selectedCafe.id}`).remove();
        onToast("카페가 삭제되었습니다.");
      } catch (error) {
        console.error(error);
        onToast("카페 삭제에 실패했습니다.");
      }
    }

    async function updateCafe(event) {
      event.preventDefault();
      if (!selectedCafe || !db) return onToast("카페 수정에 실패했습니다.");
      const form = new FormData(event.currentTarget);
      try {
        await db.ref(`cafes/${selectedCafe.id}`).update({
          name: form.get("name"),
          location: form.get("location"),
          distanceText: form.get("distanceText"),
          distanceMeters: Number(form.get("distanceMeters")),
          hours: form.get("hours"),
          tags: splitTags(form.get("tags")),
          updatedAt: today()
        });
        onToast("카페 정보가 수정되었습니다.");
      } catch (error) {
        console.error(error);
        onToast("카페 수정에 실패했습니다.");
      }
    }

    async function addMenu(event) {
      event.preventDefault();
      if (!selectedCafe || !db) return onToast("메뉴 추가에 실패했습니다.");
      const form = new FormData(event.currentTarget);
      const date = today();
      try {
        await db.ref(`cafes/${selectedCafe.id}/menus/menu_${Date.now()}`).set({
          name: form.get("name"),
          category: form.get("category"),
          price: Number(form.get("price")),
          updatedAt: date
        });
        await db.ref(`cafes/${selectedCafe.id}`).update({ updatedAt: date });
        event.currentTarget.reset();
        onToast("메뉴가 추가되었습니다.");
      } catch (error) {
        console.error(error);
        onToast("메뉴 추가에 실패했습니다.");
      }
    }

    async function deleteMenu(menu) {
      if (!selectedCafe || !db || !window.confirm(`${menu.name} 메뉴를 삭제할까요?`)) return;
      try {
        await db.ref(`cafes/${selectedCafe.id}/menus/${menu.id}`).remove();
        await db.ref(`cafes/${selectedCafe.id}`).update({ updatedAt: today() });
        onToast("메뉴가 삭제되었습니다.");
      } catch (error) {
        console.error(error);
        onToast("메뉴 삭제에 실패했습니다.");
      }
    }

    return h("section", { className: "panel wide" },
      h("div", { className: "section-head" },
        h("div", null, h("p", { className: "eyebrow" }, "관리자"), h("h2", null, "카페·메뉴 관리")),
        h("select", { value: selectedCafe ? selectedCafe.id : "", onChange: (event) => setSelectedCafeId(event.target.value) },
          cafes.map((cafe) => h("option", { value: cafe.id, key: cafe.id }, cafe.name))
        )
      ),
      h("div", { className: "manager-grid" },
        h("form", { className: "stack", onSubmit: addCafe },
          h("h3", null, "카페 추가"),
          h("input", { name: "name", placeholder: "카페명", required: true }),
          h("input", { name: "location", placeholder: "위치", required: true }),
          h("input", { name: "distanceText", placeholder: "거리 표시", required: true }),
          h("input", { name: "distanceMeters", placeholder: "거리(m)", type: "number", min: "0", required: true }),
          h("input", { name: "hours", placeholder: "영업시간", required: true }),
          h("input", { name: "tags", placeholder: "태그, 쉼표로 구분" }),
          h("button", { className: "primary", type: "submit" }, "카페 추가")
        ),
        h("form", { className: "stack", onSubmit: addMenu },
          h("h3", null, selectedCafe ? `${selectedCafe.name} 메뉴 추가` : "메뉴 추가"),
          h("input", { name: "name", placeholder: "메뉴명", required: true }),
          h("select", { name: "category", required: true }, CATEGORIES.map((item) => h("option", { key: item, value: item }, item))),
          h("input", { name: "price", placeholder: "가격", type: "number", min: "0", max: "20000", step: "100", required: true }),
          h("button", { className: "primary", type: "submit", disabled: !selectedCafe }, "메뉴 추가"),
          h("button", { className: "danger", type: "button", onClick: deleteCafe, disabled: !selectedCafe }, "선택 카페 삭제")
        ),
        selectedCafe ? h("form", { className: "stack", onSubmit: updateCafe, key: selectedCafe.id },
          h("h3", null, "선택 카페 수정"),
          h("input", { name: "name", defaultValue: selectedCafe.name, placeholder: "카페명", required: true }),
          h("input", { name: "location", defaultValue: selectedCafe.location, placeholder: "위치", required: true }),
          h("input", { name: "distanceText", defaultValue: selectedCafe.distanceText, placeholder: "거리 표시", required: true }),
          h("input", { name: "distanceMeters", defaultValue: selectedCafe.distanceMeters, placeholder: "거리(m)", type: "number", min: "0", required: true }),
          h("input", { name: "hours", defaultValue: selectedCafe.hours, placeholder: "영업시간", required: true }),
          h("input", { name: "tags", defaultValue: selectedCafe.tags.join(", "), placeholder: "태그, 쉼표로 구분" }),
          h("button", { className: "primary", type: "submit" }, "카페 수정")
        ) : null
      ),
      selectedCafe ? h("div", { className: "menu-table" },
        selectedCafe.menus.length ? selectedCafe.menus.map((menu) => h("div", { className: "menu-row", key: menu.id },
          h("span", null, menu.name),
          h("span", null, menu.category),
          h("strong", null, money(menu.price)),
          h("button", { className: "secondary", type: "button", onClick: () => onEditPrice({ cafe: selectedCafe, menu }) }, "가격 수정"),
          h("button", { className: "danger", type: "button", onClick: () => deleteMenu(menu) }, "삭제")
        )) : h("p", { className: "empty" }, "등록된 메뉴가 없습니다.")
      ) : null
    );
  }

  async function loadSeed() {
    const response = await fetch("seed-cafes.json", { cache: "no-store" });
    if (!response.ok) throw new Error("seed-cafes.json을 불러오지 못했습니다.");
    return response.json();
  }

  function initFirebase() {
    if (db) return;
    if (!window.firebase) throw new Error("Firebase SDK가 로드되지 않았습니다.");
    if (!config.databaseURL) throw new Error("databaseURL이 필요합니다.");
    if (!window.firebase.apps.length) window.firebase.initializeApp(config);
    db = window.firebase.database();
  }

  function normalizeCafes(data) {
    return Object.entries(data || {}).map(([id, cafe]) => ({
      id,
      name: cafe.name || "이름 없는 카페",
      location: cafe.location || "",
      distanceText: cafe.distanceText || "",
      distanceMeters: Number(cafe.distanceMeters || 999999),
      hours: cafe.hours || "",
      tags: Array.isArray(cafe.tags) ? cafe.tags : [],
      updatedAt: cafe.updatedAt || "",
      menus: Object.entries(cafe.menus || {}).map(([menuId, menu]) => ({
        id: menuId,
        name: menu.name || "이름 없는 메뉴",
        category: menu.category || "기타",
        price: Number(menu.price || 0),
        updatedAt: menu.updatedAt || cafe.updatedAt || "",
        key: compact(menu.name)
      }))
    })).sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name, "ko"));
  }

  function normalizeReports(data) {
    return Object.entries(data || {}).map(([id, report]) => ({ id, ...report }));
  }

  function collectDrinkGroups(cafes) {
    const map = new Map();
    cafes.forEach((cafe) => {
      cafe.menus.forEach((menu) => {
        if (!map.has(menu.key)) {
          map.set(menu.key, { key: menu.key, name: menu.name, category: menu.category, prices: [] });
        }
        const drink = map.get(menu.key);
        drink.prices.push(menu.price);
        if (menu.name.length < drink.name.length) drink.name = menu.name;
      });
    });
    return [...map.values()].map((drink) => ({
      ...drink,
      lowestPrice: Math.min(...drink.prices)
    })).sort((a, b) => categoryIndex(a.category) - categoryIndex(b.category) || a.name.localeCompare(b.name, "ko"));
  }

  function buildRanking(cafes, key) {
    return cafes.flatMap((cafe) => {
      const menus = cafe.menus.filter((menu) => menu.key === key).sort((a, b) => a.price - b.price);
      return menus[0] ? [{ cafe, menu: menus[0] }] : [];
    }).sort((a, b) => a.menu.price - b.menu.price || a.cafe.distanceMeters - b.cafe.distanceMeters || a.cafe.name.localeCompare(b.cafe.name, "ko"));
  }

  function compact(value) {
    return String(value || "").replace(/\s+/g, "").toLowerCase();
  }

  function categoryIndex(category) {
    const index = CATEGORIES.indexOf(category);
    return index === -1 ? CATEGORIES.length : index;
  }

  function money(value) {
    return `${Number(value || 0).toLocaleString("ko-KR")}원`;
  }

  function distanceText(cafe) {
    return `${cafe.distanceText}${cafe.distanceMeters ? ` · ${cafe.distanceMeters}m` : ""}`;
  }

  function today() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function shortDate(value) {
    return value ? String(value).slice(0, 10) : "확인 필요";
  }

  function formatDateTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "시간 확인 필요" : date.toLocaleString("ko-KR");
  }

  function splitTags(value) {
    return String(value || "").split(",").map((tag) => tag.trim()).filter(Boolean);
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Firebase request timed out")), ms))
    ]);
  }

  ReactDOM.createRoot(rootEl).render(h(App));
})();
