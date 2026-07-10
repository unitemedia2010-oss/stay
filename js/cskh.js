// UNITESTAYCATION/js/cskh.js
// V15.3 CSKH: booking-first workflow, proof-gated statuses, inline bill upload and clear payment flow.

const cskhFallbackRooms = Array.isArray(window.rooms) ? window.rooms : (typeof rooms !== "undefined" ? rooms : []);
const cskhState = {
  rooms: cskhFallbackRooms,
  units: window.UniteOps.roomUnitsFromRooms(cskhFallbackRooms),
  bookings: window.UniteOps.loadBookings(),
  search: "",
  status: "all",
  source: "all",
  weekStart: null,
  calendarBranch: "all",
  selectedBookingId: "",
  liveResult: null,
  inventoryResult: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escape = (value = "") => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#039;"
}[character]));

const cskhStatusLabel = status => window.UniteOps.statuses[status] || status;
const cskhBranches = () => [...new Set(cskhState.rooms.map(room => room.location).filter(Boolean))];
const cskhSources = () => [...new Set([...window.UniteOps.sources, ...cskhState.bookings.map(booking => booking.source).filter(Boolean)])];
const cskhUnits = () => cskhState.units;
const saveLocal = () => window.UniteOps.saveBookings(cskhState.bookings);
const syncState = (target, text) => { const element = $(target); if (element) element.textContent = text; };
const currentProfileName = () => window.UniteAuth?.profile?.()?.full_name || window.UniteAuth?.profile?.()?.email || "CSKH";

const statusOrder = ["new", "consulting", "holding", "deposited", "paid", "checked_in", "checked_out"];
const statusRank = status => statusOrder.indexOf(status);
const currentEditingBooking = () => cskhState.bookings.find(row => row.id === $("#bookingForm")?.editingId?.value) || null;
const hasDepositProof = booking => Boolean(booking?.depositBillPath || booking?.depositBillUrl);
const hasFullProof = booking => Boolean(booking?.fullPaymentBillPath || booking?.fullPaymentBillUrl);
const pendingDepositProof = () => Boolean($("#depositBill")?.files?.[0]);
const pendingFullProof = () => Boolean($("#fullPaymentBill")?.files?.[0]);
const hasDepositProofInForm = () => pendingDepositProof() || hasDepositProof(currentEditingBooking());
const hasFullProofInForm = () => pendingFullProof() || hasFullProof(currentEditingBooking());
const setNowValue = target => {
  const input = typeof target === "string" ? document.getElementById(target) : target;
  if (input) input.value = window.UniteOps.toDatetimeLocal(new Date());
};

const parseMoney = value => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const normalized = String(value ?? "").replace(/[^0-9-]/g, "");
  const number = Number(normalized || 0);
  return Number.isFinite(number) ? number : 0;
};

const formatMoney = value => {
  const number = parseMoney(value);
  return number ? new Intl.NumberFormat("vi-VN").format(number) : "";
};

const setMoneyValue = (input, value, { zero = false } = {}) => {
  if (!input) return;
  const number = parseMoney(value);
  input.value = number || zero ? new Intl.NumberFormat("vi-VN").format(number) : "";
};

const formatMoneyWhileTyping = input => {
  const digits = String(input.value || "").replace(/\D/g, "");
  input.value = digits ? new Intl.NumberFormat("vi-VN").format(Number(digits)) : "";
};

const packageHours = () => ({
  "3 tiếng": 3,
  "4 tiếng": 4,
  "8 tiếng": 8,
  "Theo ngày": 16,
  "Qua đêm": 12
}[$("#bookingPackage")?.value] || 3);

const updateProofSummary = () => {
  const form = $("#bookingForm");
  if (!form) return;
  const total = parseMoney(form.total.value);
  const deposit = parseMoney(form.deposit.value);
  const paid = Math.max(parseMoney(form.paid.value), deposit);
  const balance = Math.max(0, total - paid);
  const editing = currentEditingBooking();

  $("#depositProofAmount").textContent = window.UniteOps.money(deposit || 0);
  $("#fullProofAmount").textContent = window.UniteOps.money(balance || 0);

  const depositReady = hasDepositProofInForm();
  const fullReady = hasFullProofInForm();
  const depositStatus = $("#depositProofStatus");
  const fullStatus = $("#fullProofStatus");
  depositStatus.textContent = depositReady ? (pendingDepositProof() ? "Bill mới đã chọn" : "Đã có bill") : "Chưa có bill";
  fullStatus.textContent = fullReady ? (pendingFullProof() ? "Bill mới đã chọn" : "Đã có bill") : "Chưa có bill";
  depositStatus.classList.toggle("ready", depositReady);
  fullStatus.classList.toggle("ready", fullReady);

  const viewDeposit = $("#viewDepositProof");
  const viewFull = $("#viewFullProof");
  if (viewDeposit) viewDeposit.hidden = !hasDepositProof(editing);
  if (viewFull) viewFull.hidden = !hasFullProof(editing);

  const hint = $("#statusGuardHint");
  if (hint) {
    hint.textContent = fullReady
      ? "Đã có bill thanh toán: có thể chuyển sang Đã thanh toán."
      : depositReady
        ? "Đã có bill cọc. Cần thêm bill thanh toán trước khi đẩy lên Đã thanh toán."
        : "Đã cọc cần bill cọc; Đã thanh toán cần bill thanh toán.";
  }
};

const autoStatusFromProofs = () => {
  const form = $("#bookingForm");
  if (!form) return;
  const current = form.status.value || "new";
  if (["cancelled", "no_show", "checked_in", "checked_out"].includes(current)) return;
  const total = parseMoney(form.total.value);
  const deposit = parseMoney(form.deposit.value);
  const paid = Math.max(parseMoney(form.paid.value), deposit);
  const projectedFullPaid = pendingFullProof() ? total : paid;

  if (hasFullProofInForm() && total > 0 && projectedFullPaid >= total) {
    form.status.value = "paid";
    form.status.dataset.previous = "paid";
  } else if (deposit > 0 && hasDepositProofInForm() && statusRank(current) < statusRank("deposited")) {
    form.status.value = "deposited";
    form.status.dataset.previous = "deposited";
  }
};

const syncMoneySummary = ({ depositChanged = false } = {}) => {
  const form = $("#bookingForm");
  if (!form) return;
  const total = parseMoney(form.total.value);
  const deposit = Math.min(parseMoney(form.deposit.value), total || Number.MAX_SAFE_INTEGER);
  const paidInput = form.paid;
  const hasExtraPaid = paidInput.dataset.extraPaid === "1";

  if (depositChanged && !hasExtraPaid) paidInput.value = String(deposit);
  const paid = Math.max(parseMoney(paidInput.value), deposit);
  if (!hasExtraPaid) paidInput.value = String(paid);

  setMoneyValue($("#bookingBalance"), Math.max(0, total - paid), { zero: true });
  updateProofSummary();
  autoStatusFromProofs();
};

const ensureDateOrder = ({ forcePackageDuration = false, showMessage = true } = {}) => {
  const checkin = $("#bookingCheckin");
  const checkout = $("#bookingCheckout");
  const hint = $("#dateRangeHint");
  if (!checkin || !checkout) return true;

  checkout.min = checkin.value || "";
  if (!checkin.value) {
    checkout.setCustomValidity("");
    hint?.classList.remove("invalid", "valid");
    return true;
  }

  const start = new Date(checkin.value).getTime();
  let end = checkout.value ? new Date(checkout.value).getTime() : Number.NaN;
  if (forcePackageDuration || Number.isNaN(end) || end <= start) {
    checkout.value = window.UniteOps.addHoursLocal(checkin.value, packageHours());
    end = new Date(checkout.value).getTime();
  }

  const valid = Number.isFinite(start) && Number.isFinite(end) && end > start;
  checkout.setCustomValidity(valid ? "" : "Check-out phải sau check-in.");
  if (hint && showMessage) {
    hint.textContent = valid ? "Thời gian hợp lệ. Check-out luôn được khóa sau check-in." : "Check-out phải sau check-in. Hệ thống không cho lưu lịch ngược.";
    hint.classList.toggle("valid", valid);
    hint.classList.toggle("invalid", !valid);
  }
  return valid;
};

const resetFilePicker = root => {
  $$(".file-picker", root).forEach(picker => {
    const name = $(".file-picker-name", picker);
    if (name) name.textContent = "Chưa chọn file";
  });
};

const bindFilePickers = () => {
  $$(".file-picker input[type='file']").forEach(input => {
    input.addEventListener("change", () => {
      const label = $(".file-picker-name", input.closest(".file-picker"));
      if (label) label.textContent = input.files?.[0]?.name || "Chưa chọn file";
    });
  });
};

const loadLiveInventory = async () => {
  const result = await window.UniteOps.loadInventoryAsync();
  cskhState.inventoryResult = result;
  cskhState.rooms = result.rooms || cskhFallbackRooms;
  cskhState.units = result.units || window.UniteOps.roomUnitsFromRooms(cskhState.rooms);
  return result;
};

const loadLiveBookings = async () => {
  syncState("#cskhSupabaseSyncState", "Đang tải Supabase...");
  const result = await window.UniteOps.loadBookingsAsync();
  cskhState.liveResult = result;
  cskhState.bookings = result.rows;
  saveLocal();
  syncState("#cskhSupabaseSyncState", result.ok
    ? `Đã tải ${result.rows.length} booking live.`
    : `Đang dùng local: ${result.reason || result.message || "chưa live"}`);
  renderAll();
};

const renderSelects = () => {
  const sourceValue = $("#bookingSource")?.value;
  const statusValue = $("#bookingStatus")?.value;
  const branchValue = $("#bookingBranch")?.value;
  const statusFilterValue = $("#cskhStatusFilter")?.value || cskhState.status;
  const sourceFilterValue = $("#cskhSourceFilter")?.value || cskhState.source;
  const calendarBranchValue = $("#calendarBranch")?.value || cskhState.calendarBranch;

  $("#bookingSource").innerHTML = cskhSources().map(source => `<option value="${escape(source)}">${escape(source)}</option>`).join("");
  $("#bookingStatus").innerHTML = Object.entries(window.UniteOps.statuses).map(([key, value]) => `<option value="${key}">${value}</option>`).join("");
  $("#cskhStatusFilter").innerHTML = `<option value="all">Tất cả</option>${Object.entries(window.UniteOps.statuses).map(([key, value]) => `<option value="${key}">${value}</option>`).join("")}`;
  $("#cskhSourceFilter").innerHTML = `<option value="all">Tất cả</option>${cskhSources().map(source => `<option value="${escape(source)}">${escape(source)}</option>`).join("")}`;
  $("#bookingBranch").innerHTML = cskhBranches().map(branch => `<option value="${escape(branch)}">${escape(branch)}</option>`).join("");
  $("#calendarBranch").innerHTML = `<option value="all">Tất cả chi nhánh</option>${cskhBranches().map(branch => `<option value="${escape(branch)}">${escape(branch)}</option>`).join("")}`;

  if (cskhSources().includes(sourceValue)) $("#bookingSource").value = sourceValue;
  if (window.UniteOps.statuses[statusValue]) $("#bookingStatus").value = statusValue;
  if (cskhBranches().includes(branchValue)) $("#bookingBranch").value = branchValue;
  else $("#bookingBranch").value = cskhBranches()[0] || "";
  $("#cskhStatusFilter").value = statusFilterValue;
  $("#cskhSourceFilter").value = sourceFilterValue;
  $("#calendarBranch").value = calendarBranchValue;
  renderRoomOptions();
};

const renderRoomOptions = () => {
  const branch = $("#bookingBranch")?.value || cskhBranches()[0] || "";
  const roomSelect = $("#bookingRoom");
  const selected = roomSelect.value;
  const roomRows = cskhState.rooms.filter(room => room.location === branch);
  roomSelect.innerHTML = roomRows.map(room => `<option value="${room.id}" ${room.status === "maintenance" ? "disabled" : ""}>${escape(room.name)} · ${room.inventory || 0} phòng${room.status === "maintenance" ? " · bảo trì" : ""}</option>`).join("");
  if (roomRows.some(room => room.id === selected)) roomSelect.value = selected;
  renderUnitOptions();
};

const draftFromForm = () => {
  const form = $("#bookingForm");
  const room = cskhState.rooms.find(row => row.id === form.roomId.value) || {};
  const unit = cskhUnits().find(row => row.code === form.roomUnitCode.value) || {};
  const previous = cskhState.bookings.find(booking => booking.id === form.editingId.value);
  const deposit = parseMoney(form.deposit.value);
  const paid = Math.max(parseMoney(form.paid.value), deposit);

  return {
    id: form.editingId.value || `US-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(16).slice(2, 7).toUpperCase()}`,
    supabaseId: previous?.supabaseId,
    createdAt: previous?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    source: form.source.value,
    customerName: form.customerName.value.trim(),
    phone: form.phone.value.trim(),
    email: form.email.value.trim(),
    branch: form.branch.value,
    roomId: form.roomId.value,
    roomName: room.name || form.roomId.value,
    roomUnitCode: form.roomUnitCode.value,
    roomUnitName: unit.unitName || unit.unit_name || form.roomUnitCode.value,
    checkinAt: form.checkinAt.value,
    checkoutAt: form.checkoutAt.value,
    stayDate: form.checkinAt.value ? window.UniteOps.isoDate(form.checkinAt.value) : "",
    checkoutDate: form.checkoutAt.value ? window.UniteOps.isoDate(form.checkoutAt.value) : "",
    packageLabel: form.packageLabel.value,
    guests: Number(form.guests.value || 2),
    total: parseMoney(form.total.value),
    deposit,
    paid,
    paymentMethod: form.paymentMethod.value,
    status: form.status.value,
    assignedTo: form.assignedTo.value.trim() || currentProfileName(),
    externalRef: form.externalRef.value.trim(),
    note: form.note.value.trim(),
    depositBillUrl: previous?.depositBillUrl || "",
    fullPaymentBillUrl: previous?.fullPaymentBillUrl || "",
    depositBillPath: previous?.depositBillPath || "",
    fullPaymentBillPath: previous?.fullPaymentBillPath || ""
  };
};

const renderUnitOptions = () => {
  const form = $("#bookingForm");
  const roomId = form.roomId.value;
  const draft = { ...draftFromForm(), roomId };
  const units = cskhUnits().filter(unit => unit.roomId === roomId);
  const old = form.roomUnitCode.value;

  form.roomUnitCode.innerHTML = units.map(unit => {
    const conflicts = window.UniteOps.findConflicts(cskhState.bookings, { ...draft, roomUnitCode: unit.code }, form.editingId.value);
    const unavailable = unit.status !== "available";
    const label = `${unit.unitName} ${unavailable ? "· bảo trì" : conflicts.length ? "· bận giờ này" : "· trống"}`;
    return `<option value="${unit.code}" ${unavailable ? "disabled" : ""} ${conflicts.length ? "data-busy='1'" : ""}>${escape(label)}</option>`;
  }).join("");

  if (units.some(unit => unit.code === old)) form.roomUnitCode.value = old;
  renderConflictWarning();
};

const renderConflictWarning = () => {
  const warning = $("#conflictWarning");
  const draft = draftFromForm();
  const conflicts = window.UniteOps.findConflicts(cskhState.bookings, draft, $("#bookingForm").editingId.value);

  if (!conflicts.length) {
    const free = window.UniteOps.availableUnits(cskhState.bookings, draft, cskhUnits());
    warning.classList.toggle("show", free.length === 0 && Boolean(draft.roomId));
    warning.innerHTML = free.length === 0 && draft.roomId
      ? "Layout này đã kín tất cả phòng trong khung giờ đang chọn. Hãy đổi giờ hoặc đổi layout."
      : "";
    return conflicts;
  }

  warning.classList.add("show");
  warning.innerHTML = `<b>Cảnh báo trùng lịch theo giờ:</b><br>${conflicts.map(conflict => `${escape(conflict.roomUnitName || conflict.roomUnitCode)} · ${escape(conflict.customerName)} · ${window.UniteOps.dateTime(conflict.checkinAt)} → ${window.UniteOps.dateTime(conflict.checkoutAt)}`).join("<br>")}`;
  return conflicts;
};

const filteredBookings = () => {
  const query = cskhState.search.trim().toLowerCase();
  return cskhState.bookings.filter(booking => {
    if (cskhState.status !== "all" && booking.status !== cskhState.status) return false;
    if (cskhState.source !== "all" && booking.source !== cskhState.source) return false;
    if (!query) return true;
    return [booking.id, booking.customerName, booking.phone, booking.roomId, booking.roomName, booking.roomUnitCode, booking.branch, booking.note, booking.externalRef]
      .some(value => String(value || "").toLowerCase().includes(query));
  });
};

const renderBookings = () => {
  const rows = filteredBookings().sort((a, b) => new Date(b.checkinAt) - new Date(a.checkinAt));
  $("#bookingList").innerHTML = rows.map(booking => {
    const depositProof = hasDepositProof(booking);
    const fullProof = hasFullProof(booking);
    const currentIndex = statusOrder.indexOf(booking.status);
    const nextStatus = statusOrder[Math.min(Math.max(currentIndex, 0) + 1, statusOrder.length - 1)] || "consulting";
    const canAdvance = !(nextStatus === "deposited" && (!depositProof || Number(booking.deposit || 0) <= 0))
      && !(statusRank(nextStatus) >= statusRank("paid") && !fullProof);
    return `
    <article class="booking-row ${cskhState.selectedBookingId === booking.id ? "selected" : ""}">
      <div class="booking-main-copy">
        <strong>${escape(booking.customerName)} · ${escape(booking.phone)}</strong>
        <p>${escape(booking.roomName)} · ${escape(booking.roomUnitName || booking.roomUnitCode)} · ${window.UniteOps.dateTime(booking.checkinAt)} → ${window.UniteOps.dateTime(booking.checkoutAt)}</p>
        <p>${escape(booking.source)} · <b>${cskhStatusLabel(booking.status)}</b> · ${escape(booking.assignedTo || "")}</p>
        <div class="booking-proof-row">
          ${depositProof
            ? `<button class="proof-pill ready" type="button" data-open-bill="deposit" data-booking-id="${escape(booking.id)}">Xem bill cọc</button>`
            : `<span class="proof-pill missing">Chưa có bill cọc</span>`}
          ${fullProof
            ? `<button class="proof-pill ready" type="button" data-open-bill="full" data-booking-id="${escape(booking.id)}">Xem bill thanh toán</button>`
            : `<span class="proof-pill missing">Chưa có bill thanh toán</span>`}
        </div>
      </div>
      <div class="booking-meta">
        <span>${window.UniteOps.money(booking.total)}</span>
        <small>Cọc/thu: ${window.UniteOps.money(booking.paid || booking.deposit)} · Còn: ${window.UniteOps.money(window.UniteOps.bookingBalance(booking))}</small>
      </div>
      <div class="booking-actions">
        <button class="btn soft small" type="button" data-edit="${booking.id}">Sửa đơn</button>
        <button class="btn soft small" type="button" data-select-payment="${booking.id}">${depositProof || fullProof ? "Cập nhật bill" : "Thêm bill"}</button>
        <button class="btn soft small ${canAdvance ? "" : "is-locked"}" type="button" data-next="${booking.id}" title="${canAdvance ? "Đẩy sang trạng thái kế tiếp" : "Cần bill hợp lệ trước khi đẩy trạng thái"}">${canAdvance ? "Đẩy trạng thái" : "Thiếu bill"}</button>
        ${window.UniteAuth?.hasRole?.(["super_admin", "admin"]) ? `<button class="btn soft small" type="button" data-delete="${booking.id}">Xóa</button>` : ""}
      </div>
    </article>`;
  }).join("") || `<p class="sync-note">Chưa có booking phù hợp bộ lọc.</p>`;
  bindBookingButtons();
};

const weekDays = () => {
  const start = new Date(cskhState.weekStart || window.UniteOps.startOfWeek(new Date()));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
};

const renderCalendar = () => {
  const days = weekDays();
  const branch = cskhState.calendarBranch;
  const units = cskhUnits().filter(unit => branch === "all" || unit.branch === branch);
  const mount = $("#bookingCalendar");
  const head = `<div class="calendar-head"><div>Phòng</div>${days.map(day => `<div>${day.toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" })}</div>`).join("")}</div>`;
  const rows = units.map(unit => `<div class="calendar-row"><div class="calendar-room">${escape(unit.roomName)}<small>${escape(unit.branch)} · ${escape(unit.unitName)}</small></div>${days.map(day => {
    const dayStart = new Date(day); dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(day); dayEnd.setHours(23, 59, 59, 999);
    const bookings = cskhState.bookings.filter(booking => booking.roomUnitCode === unit.code && window.UniteOps.rangesOverlap(booking.checkinAt, booking.checkoutAt, dayStart, dayEnd) && window.UniteOps.activeStatuses.includes(booking.status));
    return `<div class="calendar-cell ${bookings.length ? "busy" : "free"}">${bookings.map(booking => `<div class="calendar-booking">${escape(booking.customerName)} · ${escape(booking.phone)}<small>${new Date(booking.checkinAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} → ${new Date(booking.checkoutAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}<br>${cskhStatusLabel(booking.status)} · ${window.UniteOps.money(booking.total)}</small></div>`).join("") || `<small>Trống</small>`}</div>`;
  }).join("")}</div>`).join("");
  mount.innerHTML = head + rows;
};

const bindBookingButtons = () => {
  $$('[data-edit]').forEach(button => button.addEventListener('click', () => fillForm(cskhState.bookings.find(booking => booking.id === button.dataset.edit))));
  $$('[data-select-payment]').forEach(button => button.addEventListener('click', () => focusPaymentProof(button.dataset.selectPayment)));
  $$('[data-next]').forEach(button => button.addEventListener('click', () => advanceStatus(button.dataset.next)));
  $$('[data-delete]').forEach(button => button.addEventListener('click', () => deleteBooking(button.dataset.delete)));
  $$('[data-open-bill]').forEach(button => button.addEventListener('click', () => {
    const booking = cskhState.bookings.find(row => row.id === button.dataset.bookingId);
    openBookingProof(booking, button.dataset.openBill);
  }));
};

const openBookingProof = async (booking, type) => {
  if (!booking) return alert("Không tìm thấy booking.");
  const isDeposit = type === "deposit";
  const path = isDeposit ? booking.depositBillPath : booking.fullPaymentBillPath;
  const url = isDeposit ? booking.depositBillUrl : booking.fullPaymentBillUrl;
  try {
    await window.UniteOps.openStoredFileAsync(window.UNITE_SUPABASE_CONFIG.paymentBillBucket || "payment-bills", path, url);
  } catch (error) {
    alert(error.message || "Không mở được bill.");
  }
};

const fillForm = booking => {
  if (!booking) return;
  const form = $("#bookingForm");
  cskhState.selectedBookingId = booking.id;
  form.editingId.value = booking.id;
  form.source.value = booking.source || "Website";
  form.customerName.value = booking.customerName || "";
  form.phone.value = booking.phone || "";
  form.email.value = booking.email || "";
  form.branch.value = booking.branch || "";
  renderRoomOptions();
  form.roomId.value = booking.roomId || "";
  renderUnitOptions();
  form.roomUnitCode.value = booking.roomUnitCode || "";
  form.checkinAt.value = String(booking.checkinAt || "").slice(0, 16);
  form.checkoutAt.value = String(booking.checkoutAt || "").slice(0, 16);
  form.packageLabel.value = booking.packageLabel || "3 tiếng";
  form.guests.value = booking.guests || 2;
  setMoneyValue(form.total, booking.total);
  setMoneyValue(form.deposit, booking.deposit);
  form.paid.value = String(Number(booking.paid || 0));
  form.paid.dataset.extraPaid = Number(booking.paid || 0) > Number(booking.deposit || 0) ? "1" : "0";
  form.paymentMethod.value = booking.paymentMethod || "Chưa thu";
  form.status.value = booking.status || "new";
  form.status.dataset.previous = form.status.value;
  form.assignedTo.value = booking.assignedTo || currentProfileName();
  form.externalRef.value = booking.externalRef || "";
  form.note.value = booking.note || "";
  setNowValue("depositPaidAt");
  setNowValue("fullPaidAt");
  resetFilePicker(form);
  syncMoneySummary();
  ensureDateOrder({ showMessage: true });
  renderConflictWarning();
  renderBookings();
  window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 105, behavior: "smooth" });
};

const clearForm = () => {
  const form = $("#bookingForm");
  form.reset();
  cskhState.selectedBookingId = "";
  form.editingId.value = "";
  form.paid.value = "0";
  form.paid.dataset.extraPaid = "0";
  form.checkinAt.value = window.UniteOps.toDatetimeLocal(new Date());
  form.checkoutAt.value = window.UniteOps.addHoursLocal(form.checkinAt.value, 3);
  form.assignedTo.value = currentProfileName();
  setMoneyValue(form.total, 0);
  setMoneyValue(form.deposit, 0);
  setNowValue("depositPaidAt");
  setNowValue("fullPaidAt");
  resetFilePicker(form);
  renderSelects();
  form.status.value = "new";
  form.status.dataset.previous = "new";
  ensureDateOrder({ showMessage: true });
  syncMoneySummary();
  renderConflictWarning();
  renderBookings();
};

const focusPaymentProof = id => {
  const booking = cskhState.bookings.find(row => row.id === id);
  if (!booking) return;
  fillForm(booking);
  setTimeout(() => $("#paymentProofSection")?.scrollIntoView({ behavior: "smooth", block: "start" }), 180);
};

const saveBooking = async booking => {
  const index = cskhState.bookings.findIndex(row => row.id === booking.id);
  const result = booking.supabaseId
    ? await window.UniteOps.updateBookingAsync(booking)
    : await window.UniteOps.createBookingAsync(booking);
  const liveExpected = window.UniteOps.isSupabaseConfigured() && Boolean(window.UniteAuth?.session?.()?.access_token);

  if (liveExpected && !result.ok) {
    syncState("#cskhSupabaseSyncState", `Không lưu được Supabase: ${result.message || result.reason || "lỗi không xác định"}`);
    throw new Error(`Booking chưa được lưu. ${result.message || result.reason || "Supabase từ chối yêu cầu."}`);
  }

  const saved = result.row || booking;
  if (index >= 0) cskhState.bookings[index] = saved;
  else cskhState.bookings.unshift(saved);
  saveLocal();
  syncState("#cskhSupabaseSyncState", result.ok ? "Đã lưu Supabase." : "Đang chạy local vì chưa cấu hình Supabase.");
  syncState("#cskhSheetSyncState", result.sheet?.ok ? "Đã gửi yêu cầu backup Sheet." : "Sheet chưa cấu hình hoặc chưa gửi được.");
  renderAll();
  return saved;
};

const proofValidationMessage = draft => {
  if (["cancelled", "no_show"].includes(draft.status)) return "";
  const rank = statusRank(draft.status);
  if (draft.status === "deposited" && (draft.deposit <= 0 || !hasDepositProofInForm())) {
    return "Muốn chuyển sang Đã cọc, phải nhập tiền cọc và tải bill cọc.";
  }
  if (rank >= statusRank("paid") && !hasFullProofInForm()) {
    return "Chưa có bill thanh toán phần còn lại nên không thể chuyển sang Đã thanh toán hoặc các trạng thái sau đó.";
  }
  return "";
};

const safeStatusBeforeUpload = draft => {
  const existing = currentEditingBooking();
  if (pendingFullProof() && !hasFullProof(existing) && statusRank(draft.status) >= statusRank("paid")) {
    if (hasDepositProof(existing)) return "deposited";
    return existing?.status && statusRank(existing.status) < statusRank("paid") ? existing.status : "holding";
  }
  if (pendingDepositProof() && !hasDepositProof(existing) && draft.status === "deposited") {
    return existing?.status && statusRank(existing.status) < statusRank("deposited") ? existing.status : "holding";
  }
  return draft.status;
};

const saveBookingWithProofs = async draft => {
  const form = $("#bookingForm");
  const depositFile = form.depositBill.files?.[0] || null;
  const fullFile = form.fullPaymentBill.files?.[0] || null;
  const wantedStatus = draft.status;
  const initialDraft = { ...draft, status: safeStatusBeforeUpload(draft) };
  let saved = await saveBooking(initialDraft);

  if (depositFile) {
    if (draft.deposit <= 0) throw new Error("Đã chọn bill cọc nhưng tiền cọc đang bằng 0. Hãy nhập số tiền cọc trước.");
    const row = await window.UniteOps.savePaymentProofAsync(saved, {
      type: "deposit",
      amount: draft.deposit,
      paidAt: form.depositPaidAt.value || new Date().toISOString(),
      file: depositFile,
      method: draft.paymentMethod,
      note: "Bill cọc tải từ form tạo booking"
    });
    saved.deposit = Math.max(Number(saved.deposit || 0), row.amount);
    saved.paid = Math.max(Number(saved.paid || 0), row.amount);
    saved.depositBillUrl = row.billUrl;
    saved.depositBillPath = row.billPath;
    saved.depositUploadedAt = row.uploadedAt;
  }

  if (fullFile) {
    const outstanding = Math.max(0, Number(draft.total || 0) - Math.max(Number(draft.paid || 0), Number(draft.deposit || 0)));
    const replacementAmount = hasFullProof(currentEditingBooking())
      ? Math.max(0, Number(draft.total || 0) - Number(draft.deposit || 0))
      : 0;
    const fullAmount = outstanding || replacementAmount;
    if (fullAmount <= 0) throw new Error("Không còn số tiền cần thanh toán để ghi nhận bill thanh toán.");
    const row = await window.UniteOps.savePaymentProofAsync(saved, {
      type: "full",
      amount: fullAmount,
      paidAt: form.fullPaidAt.value || new Date().toISOString(),
      file: fullFile,
      method: draft.paymentMethod,
      note: "Bill thanh toán còn lại tải từ form tạo booking"
    });
    saved.paid = Number(draft.total || 0);
    saved.fullPaymentBillUrl = row.billUrl;
    saved.fullPaymentBillPath = row.billPath;
    saved.fullPaymentUploadedAt = row.uploadedAt;
  }

  const nowHasDeposit = hasDepositProof(saved);
  const nowHasFull = hasFullProof(saved);
  if (nowHasFull && Number(saved.total || 0) > 0) {
    saved.paid = Number(saved.total || 0);
    if (!["checked_in", "checked_out", "cancelled", "no_show"].includes(wantedStatus)) saved.status = "paid";
    else saved.status = wantedStatus;
  } else if (nowHasDeposit && Number(saved.deposit || 0) > 0) {
    if (statusRank(wantedStatus) >= statusRank("deposited") && statusRank(wantedStatus) < statusRank("paid")) saved.status = wantedStatus;
    else if (!["cancelled", "no_show"].includes(wantedStatus)) saved.status = "deposited";
  } else {
    saved.status = wantedStatus;
  }

  const finalError = (() => {
    if (saved.status === "deposited" && (!nowHasDeposit || Number(saved.deposit || 0) <= 0)) return "Đã cọc cần có tiền cọc và bill cọc.";
    if (statusRank(saved.status) >= statusRank("paid") && !nowHasFull) return "Trạng thái này cần bill thanh toán.";
    return "";
  })();
  if (finalError) throw new Error(finalError);

  return saveBooking(saved);
};

const advanceStatus = async id => {
  const booking = cskhState.bookings.find(row => row.id === id);
  if (!booking) return;
  const currentIndex = statusOrder.indexOf(booking.status);
  const nextStatus = statusOrder[Math.min(Math.max(currentIndex, 0) + 1, statusOrder.length - 1)] || "consulting";

  if (nextStatus === "deposited" && (!hasDepositProof(booking) || Number(booking.deposit || 0) <= 0)) {
    alert("Chưa thể chuyển sang Đã cọc. Hãy mở đơn, nhập tiền cọc và tải bill cọc trước.");
    return focusPaymentProof(id);
  }
  if (statusRank(nextStatus) >= statusRank("paid") && !hasFullProof(booking)) {
    alert("Booking mới chỉ có cọc. Phải tải bill thanh toán phần còn lại trước khi đẩy trạng thái.");
    return focusPaymentProof(id);
  }

  const previous = booking.status;
  booking.status = nextStatus;
  try {
    await saveBooking(booking);
  } catch (error) {
    booking.status = previous;
    renderAll();
    alert(error.message || "Không cập nhật được trạng thái.");
  }
};

const deleteBooking = async id => {
  if (!confirm("Super Admin/Admin: xóa giao dịch này?")) return;
  const booking = cskhState.bookings.find(row => row.id === id);
  if (!booking) return;
  if (booking.supabaseId) {
    const result = await window.UniteOps.deleteBookingAsync(booking);
    if (!result.ok) return alert(result.message || "Không xóa được booking trên Supabase.");
  }
  cskhState.bookings = cskhState.bookings.filter(row => row.id !== id);
  saveLocal();
  if (cskhState.selectedBookingId === id) clearForm();
  renderAll();
};

const normalizeKey = value => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/đ/g, "d")
  .replace(/[^a-z0-9]+/g, "")
  .trim();

const parseCsv = text => {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell); cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell); cell = "";
      if (row.some(value => String(value).trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += character;
    }
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map(header => String(header || "").trim());
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
};

const parseImportedDate = value => {
  if (!value && value !== 0) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) return window.UniteOps.toDatetimeLocal(value);
  if (typeof value === "number" && window.XLSX?.SSF?.parse_date_code) {
    const parsed = window.XLSX.SSF.parse_date_code(value);
    if (parsed) return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}T${String(parsed.H || 0).padStart(2, "0")}:${String(parsed.M || 0).padStart(2, "0")}`;
  }
  const text = String(value).trim();
  if (!text) return "";
  const vietnamese = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (vietnamese) return `${vietnamese[3]}-${vietnamese[2].padStart(2, "0")}-${vietnamese[1].padStart(2, "0")}T${String(vietnamese[4] || 0).padStart(2, "0")}:${String(vietnamese[5] || 0).padStart(2, "0")}`;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? "" : window.UniteOps.toDatetimeLocal(date);
};

const readBackupRows = async file => {
  const extension = String(file.name || "").split(".").pop().toLowerCase();
  if (extension === "csv") return parseCsv(await file.text());
  if (!["xlsx", "xls"].includes(extension)) throw new Error("Chỉ hỗ trợ file CSV, XLSX hoặc XLS.");
  if (!window.XLSX) throw new Error("Thư viện đọc Excel chưa tải được. Hãy kiểm tra Internet hoặc dùng file CSV.");
  const workbook = window.XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  return window.XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: false, dateNF: "yyyy-mm-dd hh:mm" });
};

const statusFromImport = value => {
  const normalized = normalizeKey(value);
  const direct = Object.keys(window.UniteOps.statuses).find(key => normalizeKey(key) === normalized);
  if (direct) return direct;
  return Object.entries(window.UniteOps.statuses).find(([, label]) => normalizeKey(label) === normalized)?.[0] || "new";
};

const sourceFromImport = value => {
  const text = String(value || "").trim();
  if (!text) return "Website";
  const matchingLabel = cskhSources().find(source => normalizeKey(source) === normalizeKey(text));
  return matchingLabel || window.UniteOps.sourceLabelByCode?.[text] || text;
};

const normalizeImportedBooking = (row, index) => {
  const normalizedRow = Object.fromEntries(Object.entries(row).map(([key, value]) => [normalizeKey(key), value]));
  const get = (...keys) => {
    for (const key of keys) {
      const value = normalizedRow[normalizeKey(key)];
      if (value !== undefined && value !== null && String(value).trim() !== "") return value;
    }
    return "";
  };

  const roomIdRaw = String(get("roomId", "room_code", "ma layout", "layout code") || "").trim();
  const roomNameRaw = String(get("roomName", "layout", "ten layout", "hang phong") || "").trim();
  const branchRaw = String(get("branch", "chi nhanh") || "").trim();
  const room = cskhState.rooms.find(item => item.id === roomIdRaw)
    || cskhState.rooms.find(item => normalizeKey(item.name) === normalizeKey(roomNameRaw) && (!branchRaw || normalizeKey(item.location) === normalizeKey(branchRaw)));
  const roomId = room?.id || roomIdRaw;
  const unitCodeRaw = String(get("roomUnitCode", "room_unit_code", "ma phong", "phong that") || "").trim();
  const unitNameRaw = String(get("roomUnitName", "room_unit_name", "ten phong") || "").trim();
  const unit = cskhUnits().find(item => item.code === unitCodeRaw)
    || cskhUnits().find(item => item.roomId === roomId && normalizeKey(item.unitName) === normalizeKey(unitNameRaw));

  const checkinAt = parseImportedDate(get("checkinAt", "checkin", "check in", "ngay nhan", "gio nhan"));
  const checkoutAt = parseImportedDate(get("checkoutAt", "checkout", "check out", "ngay tra", "gio tra"));
  const customerName = String(get("customerName", "ten khach", "khach hang") || "").trim();
  const phone = String(get("phone", "sdt", "so dien thoai", "dien thoai") || "").trim();
  const id = String(get("id", "public_code", "ma booking") || `IMPORT-${Date.now()}-${index + 1}`).trim();
  const total = parseMoney(get("total", "total_amount", "tong tien"));
  const deposit = parseMoney(get("deposit", "deposit_amount", "tien coc"));
  const paid = Math.max(parseMoney(get("paid", "paid_amount", "da thanh toan", "da thu")), deposit);

  if (!customerName) throw new Error("thiếu tên khách");
  if (!phone) throw new Error("thiếu số điện thoại");
  if (!roomId || !unit?.code && !unitCodeRaw) throw new Error("không tìm thấy layout/phòng thật");
  if (!checkinAt || !checkoutAt) throw new Error("sai định dạng check-in/check-out");
  if (new Date(checkoutAt).getTime() <= new Date(checkinAt).getTime()) throw new Error("check-out không sau check-in");

  const existing = cskhState.bookings.find(booking => booking.id === id);
  return {
    id,
    supabaseId: existing?.supabaseId,
    createdAt: parseImportedDate(get("createdAt", "created_at", "ngay tao")) || existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    checkinAt,
    checkoutAt,
    stayDate: window.UniteOps.isoDate(checkinAt),
    checkoutDate: window.UniteOps.isoDate(checkoutAt),
    branch: room?.location || branchRaw,
    roomId,
    roomName: room?.name || roomNameRaw || roomId,
    roomUnitCode: unit?.code || unitCodeRaw,
    roomUnitName: unit?.unitName || unitNameRaw || unitCodeRaw,
    customerName,
    phone,
    email: String(get("email") || "").trim(),
    source: sourceFromImport(get("source", "nguon khach")),
    status: statusFromImport(get("status", "trang thai")),
    packageLabel: String(get("packageLabel", "package_label", "goi") || "3 tiếng").trim(),
    guests: Math.max(1, Number(get("guests", "so khach") || 2)),
    total,
    deposit,
    paid,
    paymentMethod: String(get("paymentMethod", "payment_method", "phuong thuc") || "Chưa thu").trim(),
    assignedTo: String(get("assignedTo", "assigned_to", "cskh phu trach") || currentProfileName()).trim(),
    note: String(get("note", "internal_note", "ghi chu") || "").trim(),
    externalRef: String(get("externalRef", "external_ref", "ma ngoai", "ma ota") || "").trim(),
    depositBillUrl: existing?.depositBillUrl || String(get("depositBillUrl", "deposit_bill_url") || ""),
    fullPaymentBillUrl: existing?.fullPaymentBillUrl || String(get("fullPaymentBillUrl", "full_payment_bill_url") || ""),
    depositBillPath: existing?.depositBillPath || String(get("depositBillPath", "deposit_bill_path") || ""),
    fullPaymentBillPath: existing?.fullPaymentBillPath || String(get("fullPaymentBillPath", "full_payment_bill_path") || "")
  };
};

const importBackupFile = async file => {
  const input = $("#cskhImportFile");
  const state = $("#backupImportState");
  try {
    state.textContent = `Đang đọc ${file.name}...`;
    const rawRows = await readBackupRows(file);
    if (!rawRows.length) throw new Error("File không có dòng dữ liệu nào.");
    if (!confirm(`Đã đọc ${rawRows.length} dòng. Tiếp tục nhập và cập nhật các booking trùng mã?`)) return;

    const validRows = [];
    const invalidRows = [];
    rawRows.forEach((row, index) => {
      try { validRows.push(normalizeImportedBooking(row, index)); }
      catch (error) { invalidRows.push(`Dòng ${index + 2}: ${error.message}`); }
    });
    if (!validRows.length) throw new Error(`Không có dòng hợp lệ. ${invalidRows.slice(0, 3).join("; ")}`);

    let imported = 0;
    const saveErrors = [];
    const liveExpected = window.UniteOps.isSupabaseConfigured() && Boolean(window.UniteAuth?.session?.()?.access_token);

    for (let index = 0; index < validRows.length; index += 1) {
      const booking = validRows[index];
      state.textContent = `Đang nhập ${index + 1}/${validRows.length}...`;
      try {
        const result = booking.supabaseId
          ? await window.UniteOps.updateBookingAsync(booking)
          : await window.UniteOps.createBookingAsync(booking);
        if (liveExpected && !result.ok) throw new Error(result.message || result.reason || "Supabase từ chối");
        const saved = result.row || booking;
        const existingIndex = cskhState.bookings.findIndex(row => row.id === saved.id);
        if (existingIndex >= 0) cskhState.bookings[existingIndex] = saved;
        else cskhState.bookings.unshift(saved);
        imported += 1;
      } catch (error) {
        saveErrors.push(`${booking.id}: ${error.message}`);
      }
    }

    saveLocal();
    renderAll();
    state.textContent = `Đã nhập ${imported}/${validRows.length} booking.`;
    const details = [
      `Đã nhập thành công: ${imported}`,
      invalidRows.length ? `Bỏ qua sai dữ liệu: ${invalidRows.length}` : "",
      saveErrors.length ? `Lỗi lưu: ${saveErrors.length}` : ""
    ].filter(Boolean).join("\n");
    alert(`${details}${invalidRows.length ? `\n\nVí dụ lỗi:\n${invalidRows.slice(0, 5).join("\n")}` : ""}${saveErrors.length ? `\n\nVí dụ lỗi lưu:\n${saveErrors.slice(0, 5).join("\n")}` : ""}`);
  } catch (error) {
    state.textContent = "Nhập backup thất bại.";
    alert(error.message || "Không đọc được file backup.");
  } finally {
    input.value = "";
  }
};

const renderAll = () => {
  renderSelects();
  renderBookings();
  renderCalendar();
};

const bind = async () => {
  const week = window.UniteOps.startOfWeek(new Date());
  cskhState.weekStart = week;
  $("#weekStart").value = window.UniteOps.isoDate(week);
  $("#cskhAuthState").textContent = `Đã đăng nhập: ${currentProfileName()} · quyền ${window.UniteAuth?.profile?.()?.role || ""}`;

  const inventory = await loadLiveInventory();
  syncState("#cskhSupabaseSyncState", inventory.ok
    ? `Đã tải ${inventory.rooms.length} layout · ${inventory.units.length} phòng thật.`
    : `Inventory đang dùng local: ${inventory.reason || inventory.message || "chưa live"}`);

  clearForm();
  bindFilePickers();
  $$(".money-input").forEach(input => input.addEventListener("input", () => formatMoneyWhileTyping(input)));
  $("#bookingTotal").addEventListener("input", () => syncMoneySummary());
  $("#bookingDeposit").addEventListener("input", () => syncMoneySummary({ depositChanged: true }));
  $("#bookingBranch").addEventListener("change", renderRoomOptions);
  $("#bookingRoom").addEventListener("change", renderUnitOptions);
  $("#bookingUnit").addEventListener("change", renderConflictWarning);
  $("#bookingCheckin").addEventListener("change", () => {
    ensureDateOrder({ showMessage: true });
    renderUnitOptions();
    renderConflictWarning();
  });
  $("#bookingCheckout").addEventListener("change", () => {
    ensureDateOrder({ showMessage: true });
    renderUnitOptions();
    renderConflictWarning();
  });
  $("#bookingPackage").addEventListener("change", () => {
    ensureDateOrder({ forcePackageDuration: true, showMessage: true });
    renderUnitOptions();
  });

  [$("#depositBill"), $("#fullPaymentBill")].forEach(input => input.addEventListener("change", () => {
    const form = $("#bookingForm");
    if (input.files?.[0] && form.paymentMethod.value === "Chưa thu") form.paymentMethod.value = "Chuyển khoản";
    syncMoneySummary({ depositChanged: input.id === "depositBill" });
  }));

  $$('[data-now-target]').forEach(button => button.addEventListener('click', () => setNowValue(button.dataset.nowTarget)));
  $("#viewDepositProof").addEventListener("click", () => openBookingProof(currentEditingBooking(), "deposit"));
  $("#viewFullProof").addEventListener("click", () => openBookingProof(currentEditingBooking(), "full"));

  const statusSelect = $("#bookingStatus");
  statusSelect.addEventListener("focus", () => { statusSelect.dataset.previous = statusSelect.value; });
  statusSelect.addEventListener("change", () => {
    const draft = draftFromForm();
    const message = proofValidationMessage(draft);
    if (message) {
      const fallback = statusSelect.dataset.previous || (hasDepositProofInForm() ? "deposited" : "holding");
      statusSelect.value = fallback;
      alert(message);
    } else {
      statusSelect.dataset.previous = statusSelect.value;
    }
    updateProofSummary();
  });

  $("#bookingForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const saveButton = $("#saveBookingButton");
    if (!ensureDateOrder({ showMessage: true }) || !form.reportValidity()) return;
    syncMoneySummary();
    autoStatusFromProofs();
    const draft = draftFromForm();
    if (draft.total <= 0) return alert("Vui lòng nhập tổng tiền lớn hơn 0.");
    if (draft.deposit > draft.total) return alert("Tiền cọc không được lớn hơn tổng tiền.");
    const proofError = proofValidationMessage(draft);
    if (proofError) return alert(proofError);
    const conflicts = renderConflictWarning();
    if (conflicts.length && window.UniteOps.activeStatuses.includes(draft.status)) {
      return alert("Không thể lưu trạng thái giữ phòng/đã cọc/đã thanh toán/check-in vì phòng đang trùng lịch. Hãy đổi phòng, đổi giờ hoặc lưu ở trạng thái Mới/Đang tư vấn.");
    }
    try {
      saveButton.disabled = true;
      saveButton.textContent = "Đang lưu booking & bill...";
      const saved = await saveBookingWithProofs(draft);
      alert(`Đã lưu ${saved.customerName}. Trạng thái hiện tại: ${cskhStatusLabel(saved.status)}.`);
      clearForm();
    } catch (error) {
      alert(error.message || "Không lưu được booking.");
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Lưu booking & bill";
    }
  });

  $("#clearBookingForm").addEventListener("click", clearForm);
  $("#cskhSearch").addEventListener("input", event => { cskhState.search = event.target.value; renderBookings(); });
  $("#cskhStatusFilter").addEventListener("change", event => { cskhState.status = event.target.value; renderBookings(); });
  $("#cskhSourceFilter").addEventListener("change", event => { cskhState.source = event.target.value; renderBookings(); });
  $("#calendarBranch").addEventListener("change", event => { cskhState.calendarBranch = event.target.value; renderCalendar(); });
  $("#weekStart").addEventListener("change", event => { cskhState.weekStart = new Date(`${event.target.value}T00:00:00`); renderCalendar(); });
  $("#calendarPrev").addEventListener("click", () => { cskhState.weekStart.setDate(cskhState.weekStart.getDate() - 7); $("#weekStart").value = window.UniteOps.isoDate(cskhState.weekStart); renderCalendar(); });
  $("#calendarNext").addEventListener("click", () => { cskhState.weekStart.setDate(cskhState.weekStart.getDate() + 7); $("#weekStart").value = window.UniteOps.isoDate(cskhState.weekStart); renderCalendar(); });
  $("#cskhExport").addEventListener("click", () => window.UniteOps.downloadCsv(filteredBookings(), "unite-cskh-bookings.csv"));
  $("#cskhReload").addEventListener("click", loadLiveBookings);
  $("#cskhImportFile").addEventListener("change", event => {
    const file = event.target.files?.[0];
    if (file) importBackupFile(file);
  });

  $("#quickPasteBtn")?.addEventListener("click", () => {
    const text = $("#quickPasteInput")?.value || "";
    if (!text.trim()) {
      alert("Vui lòng dán nội dung tin nhắn trước.");
      return;
    }

    const roomMatch = text.match(/- Phòng:\s*(.+)/i);
    const branchMatch = text.match(/- Chi nhánh:\s*(.+)/i);
    const dateMatch = text.match(/- Ngày nhận:\s*(.+)/i);
    const packageMatch = text.match(/- Gói:\s*(.+)/i);
    const guestsMatch = text.match(/- Khách:\s*(\d+)/i);

    const form = $("#bookingForm");
    let changed = false;

    if (branchMatch && branchMatch[1]) {
      const b = branchMatch[1].trim();
      const option = Array.from(form.branch.options).find(o => o.value.includes(b) || b.includes(o.value));
      if (option) { form.branch.value = option.value; renderRoomOptions(); changed = true; }
    }

    if (roomMatch && roomMatch[1]) {
      const r = roomMatch[1].trim();
      const idMatch = r.match(/\(([^)]+)\)/);
      const roomId = idMatch ? idMatch[1] : r;
      const option = Array.from(form.roomId.options).find(o => o.value === roomId || o.text.includes(roomId));
      if (option) { form.roomId.value = option.value; renderUnitOptions(); changed = true; }
    }

    if (packageMatch && packageMatch[1]) {
      const p = packageMatch[1].trim();
      const option = Array.from(form.packageLabel.options).find(o => o.value.toLowerCase().includes(p.toLowerCase()) || p.toLowerCase().includes(o.value.toLowerCase()));
      if (option) { form.packageLabel.value = option.value; changed = true; }
    }

    if (dateMatch && dateMatch[1]) {
      const d = dateMatch[1].trim();
      if (d && form.checkinAt) {
        form.checkinAt.value = d + "T14:00";
        ensureDateOrder({ showMessage: false });
        changed = true;
      }
    }

    if (guestsMatch && guestsMatch[1] && form.guests) {
      form.guests.value = guestsMatch[1];
      changed = true;
    }

    if (changed) {
      alert("Đã điền tự động các thông tin tìm thấy. Vui lòng kiểm tra lại và điền thêm Tên khách, SĐT.");
    } else {
      alert("Không tìm thấy thông tin phù hợp theo mẫu tin nhắn hệ thống.");
    }
  });

  renderAll();
  loadLiveBookings();
};

window.addEventListener("unite:auth-ready", () => bind().catch(error => alert(error.message || "Không khởi tạo được CSKH.")));
document.addEventListener("DOMContentLoaded", () => window.UniteAuth?.require(["super_admin", "admin", "cskh"]));
