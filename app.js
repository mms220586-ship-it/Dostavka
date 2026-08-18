(function () {
  "use strict";

  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
  }

  const app = document.getElementById("app");

  const state = {
    view: "shops",
    shops: [],
    currentShop: null,
    products: [],
    cart: {}, // product_id -> { product, qty }
    freeformText: "",
    address: "",
    phone: "",
    comment: "",
    paymentMethod: "cash",
    error: "",
    lastOrderId: null,
  };

  let mainButtonHandler = null;

  function setMainButton(text, onClick) {
    if (!tg) return;
    if (mainButtonHandler) {
      tg.MainButton.offClick(mainButtonHandler);
      mainButtonHandler = null;
    }
    if (!text) {
      tg.MainButton.hide();
      return;
    }
    tg.MainButton.setText(text);
    mainButtonHandler = onClick;
    tg.MainButton.onClick(mainButtonHandler);
    tg.MainButton.show();
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || `Ошибка запроса (${res.status})`);
    }
    return res.json();
  }

  function esc(s) {
    const div = document.createElement("div");
    div.textContent = s ?? "";
    return div.innerHTML;
  }

  function fmtPrice(n) {
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  // ---------- Загрузка данных ----------

  async function loadShops() {
    state.shops = await api("/api/shops");
  }

  async function openShop(shopId) {
    const shop = state.shops.find((s) => s.id === shopId);
    if (!shop) return;
    state.currentShop = shop;
    state.cart = {};
    if (shop.order_mode === "catalog") {
      state.products = await api(`/api/shops/${shopId}/products`);
    }
    state.view = "shop";
    render();
  }

  // ---------- Корзина ----------

  function cartCount() {
    return Object.values(state.cart).reduce((sum, i) => sum + i.qty, 0);
  }

  function cartTotal() {
    return Object.values(state.cart).reduce((sum, i) => sum + i.qty * i.product.price, 0);
  }

  function changeQty(productId, delta) {
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;
    const item = state.cart[productId] || { product, qty: 0 };
    item.qty += delta;
    if (item.qty <= 0) {
      delete state.cart[productId];
    } else {
      state.cart[productId] = item;
    }
    render();
  }

  // ---------- Рендеры ----------

  function render() {
    state.error = "";
    if (state.view === "shops") renderShops();
    else if (state.view === "shop") renderShop();
    else if (state.view === "cart") renderCart();
    else if (state.view === "checkout") renderCheckout();
    else if (state.view === "payment") renderPayment();
    else if (state.view === "success") renderSuccess();
  }

  function renderShops() {
    setMainButton(null);
    if (!state.shops.length) {
      app.innerHTML = `<div class="center-message">Пока нет доступных магазинов.<br>Загляните позже.</div>`;
      return;
    }
    app.innerHTML =
      `<h1>Выберите магазин</h1>` +
      state.shops
        .map(
          (s) => `
        <div class="shop-card" onclick="__app.openShop(${s.id})">
          <h2>${esc(s.name)}</h2>
          ${s.description ? `<div class="shop-desc">${esc(s.description)}</div>` : ""}
        </div>`
        )
        .join("");
  }

  function renderShop() {
    const shop = state.currentShop;
    let html = `<a class="back-link" onclick="__app.backToShops()">← Все магазины</a><h1>${esc(shop.name)}</h1>`;
    if (shop.description) html += `<p class="shop-desc">${esc(shop.description)}</p>`;

    if (shop.order_mode === "catalog") {
      if (!state.products.length) {
        html += `<div class="center-message">В этом магазине пока нет товаров.</div>`;
      } else {
        html += state.products
          .map((p) => {
            const qty = state.cart[p.id]?.qty || 0;
            const photo = p.photo_url
              ? `<img class="product-photo" src="${p.photo_url}" />`
              : `<div class="product-photo"></div>`;
            return `
            <div class="product-card">
              ${photo}
              <div class="product-info">
                <h2>${esc(p.name)}</h2>
                ${p.description ? `<div class="product-desc">${esc(p.description)}</div>` : ""}
                <div class="product-price">${fmtPrice(p.price)}</div>
                <div class="qty-row">
                  <button class="qty-btn" onclick="__app.changeQty(${p.id}, -1)">−</button>
                  <span class="qty-value">${qty}</span>
                  <button class="qty-btn" onclick="__app.changeQty(${p.id}, 1)">+</button>
                </div>
              </div>
            </div>`;
          })
          .join("");
      }
      app.innerHTML = html;
      const count = cartCount();
      setMainButton(count > 0 ? `Корзина (${count}) — ${fmtPrice(cartTotal())}` : null, () => {
        state.view = "cart";
        render();
      });
    } else {
      html += `
        <div class="field">
          <label>Что нужно привезти?</label>
          <textarea id="freeform-input" placeholder="Опишите заказ...">${esc(state.freeformText)}</textarea>
        </div>`;
      app.innerHTML = html;
      const textarea = document.getElementById("freeform-input");
      textarea.addEventListener("input", (e) => {
        state.freeformText = e.target.value;
        updateFreeformButton();
      });
      updateFreeformButton();
    }
  }

  function updateFreeformButton() {
    const ok = state.freeformText.trim().length > 0;
    setMainButton(ok ? "Далее" : null, () => {
      if (!state.freeformText.trim()) return;
      state.view = "checkout";
      render();
    });
  }

  function renderCart() {
    let html = `<a class="back-link" onclick="__app.backToShop()">← К магазину</a><h1>Корзина</h1>`;
    const items = Object.values(state.cart);
    if (!items.length) {
      html += `<div class="center-message">Корзина пуста.</div>`;
      app.innerHTML = html;
      setMainButton(null);
      return;
    }
    html += items
      .map(
        (i) => `
      <div class="product-card">
        <div class="product-info">
          <h2>${esc(i.product.name)}</h2>
          <div class="product-price">${i.qty} × ${fmtPrice(i.product.price)} = ${fmtPrice(i.qty * i.product.price)}</div>
          <div class="qty-row">
            <button class="qty-btn" onclick="__app.changeQty(${i.product.id}, -1)">−</button>
            <span class="qty-value">${i.qty}</span>
            <button class="qty-btn" onclick="__app.changeQty(${i.product.id}, 1)">+</button>
          </div>
        </div>
      </div>`
      )
      .join("");
    html += `<div class="summary-line summary-total"><span>Итого</span><span>${fmtPrice(cartTotal())}</span></div>`;
    app.innerHTML = html;
    setMainButton("Оформить заказ", () => {
      state.view = "checkout";
      render();
    });
  }

  function renderCheckout() {
    const backTarget = state.currentShop.order_mode === "catalog" ? "backToCart" : "backToShop";
    let html = `<a class="back-link" onclick="__app.${backTarget}()">← Назад</a><h1>Доставка</h1>`;
    if (state.error) html += `<div class="error-box">${esc(state.error)}</div>`;
    html += `
      <div class="field">
        <label>Адрес доставки</label>
        <input type="text" id="address-input" placeholder="Город, улица, дом" value="${esc(state.address)}" />
      </div>
      <div class="field">
        <label>Телефон</label>
        <input type="tel" id="phone-input" placeholder="+998 90 123 45 67" value="${esc(state.phone)}" />
      </div>
      <div class="field">
        <label>Комментарий (необязательно)</label>
        <textarea id="comment-input" placeholder="Этаж, домофон, пожелания...">${esc(state.comment)}</textarea>
      </div>`;
    app.innerHTML = html;

    document.getElementById("address-input").addEventListener("input", (e) => (state.address = e.target.value));
    document.getElementById("phone-input").addEventListener("input", (e) => (state.phone = e.target.value));
    document.getElementById("comment-input").addEventListener("input", (e) => (state.comment = e.target.value));

    setMainButton("Далее", () => {
      if (state.address.trim().length < 5) {
        state.error = "Укажите полный адрес доставки.";
        render();
        return;
      }
      if (state.phone.trim().length < 7) {
        state.error = "Укажите корректный номер телефона.";
        render();
        return;
      }
      state.view = "payment";
      render();
    });
  }

  function renderPayment() {
    let html = `<a class="back-link" onclick="__app.backToCheckout()">← Назад</a><h1>Оплата</h1>`;
    if (state.error) html += `<div class="error-box">${esc(state.error)}</div>`;

    html += `
      <label class="pay-option">
        <input type="radio" name="pay" value="cash" ${state.paymentMethod === "cash" ? "checked" : ""} />
        💵 Наличные / перевод курьеру
      </label>
      <label class="pay-option">
        <input type="radio" name="pay" value="card" ${state.paymentMethod === "card" ? "checked" : ""} />
        💳 Картой (оплата уточняется у курьера — онлайн-оплата скоро)
      </label>`;

    if (state.currentShop.order_mode === "catalog") {
      html += `
        <div class="summary-line summary-total"><span>Итого к оплате</span><span>${fmtPrice(cartTotal())}</span></div>`;
    } else {
      html += `<p class="shop-desc">Сумму озвучит магазин после уточнения заказа.</p>`;
    }

    app.innerHTML = html;

    document.querySelectorAll('input[name="pay"]').forEach((el) => {
      el.addEventListener("change", (e) => (state.paymentMethod = e.target.value));
    });

    setMainButton("Подтвердить заказ", submitOrder);
  }

  async function submitOrder() {
    if (!tg) return;
    tg.MainButton.showProgress(false);
    try {
      const payload = {
        init_data: tg.initData,
        shop_id: state.currentShop.id,
        kind: state.currentShop.order_mode,
        items:
          state.currentShop.order_mode === "catalog"
            ? Object.values(state.cart).map((i) => ({ product_id: i.product.id, quantity: i.qty }))
            : [],
        freeform_text: state.freeformText,
        address: state.address,
        phone: state.phone,
        comment: state.comment,
        payment_method: state.paymentMethod,
      };
      const result = await api("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.lastOrderId = result.order_id;
      state.view = "success";
      render();
    } catch (err) {
      state.error = err.message || "Не удалось оформить заказ. Попробуйте ещё раз.";
      state.view = "payment";
      render();
    } finally {
      tg.MainButton.hideProgress();
    }
  }

  function renderSuccess() {
    setMainButton("Закрыть", () => tg && tg.close());
    app.innerHTML = `
      <div class="success-box">
        <div class="checkmark">✅</div>
        <h1>Заказ №${state.lastOrderId} принят!</h1>
        <p class="shop-desc">Мы уже передали его магазину. Ждите обновлений в чате с ботом.</p>
      </div>`;
  }

  // ---------- Навигация ----------

  function backToShops() {
    state.view = "shops";
    state.currentShop = null;
    render();
  }

  function backToShop() {
    state.view = "shop";
    render();
  }

  function backToCart() {
    state.view = "cart";
    render();
  }

  function backToCheckout() {
    state.view = "checkout";
    render();
  }

  window.__app = {
    openShop,
    changeQty,
    backToShops,
    backToShop,
    backToCart,
    backToCheckout,
  };

  // ---------- Старт ----------

  async function init() {
    try {
      await loadShops();
      state.view = "shops";
      render();
    } catch (err) {
      app.innerHTML = `<div class="error-box">Не удалось загрузить магазины: ${esc(err.message)}</div>`;
    }
  }

  init();
})();
