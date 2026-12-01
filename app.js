/* Lezza Sales Dashboard — frontend logic.
   Semua agregasi per Customer Group dilakukan dari baris customer code. */

const $ = (id) => document.getElementById(id);
const numberFormatter = new Intl.NumberFormat("id-ID");
const timeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});

const state = {
  data: null,
  region: "ALL",
  status: "ALL",
  search: "",
  sort: "nov:desc",
  chartMetric: "nov",
  expanded: new Set(),
  detailViews: {},
  loading: false,
  page: "group",
  sku: null,
  skuGroup: "ALL",
  skuSearch: "",
  skuSort: "nov:desc",
  skuLoading: false,
};

const STATUS_LABEL = {
  good: "Tercapai",
  warn: "Mendekati target",
  bad: "Perlu dorong",
  none: "Tanpa baseline L3M",
};

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);
}
function normalizeKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function money(value) {
  return numberFormatter.format(Math.round(value || 0));
}
function achievement(nov, l3m) {
  return l3m > 0 ? (nov / l3m) * 100 : null;
}
function statusOf(value) {
  if (value === null || value === undefined) return "none";
  if (value >= 100) return "good";
  if (value >= 80) return "warn";
  return "bad";
}
function percentText(value) {
  return value === null || value === undefined ? "—" : `${value.toFixed(1)}%`;
}

/* -------------------------------------------------------------------------
   Aggregation
   ------------------------------------------------------------------------- */
function aggregateGroups(data, region) {
  const map = new Map();
  for (const row of data.rows) {
    if (region !== "ALL" && row.region !== region) continue;
    let group = map.get(row.group);
    if (!group) {
      group = {
        group: row.group,
        avg2026: 0, l3m: 0, nov: 0,
        count: 0,
        regions: new Set(),
        customers: [],
      };
      map.set(row.group, group);
    }
    group.avg2026 += row.avg2026;
    group.l3m += row.l3m;
    group.nov += row.nov;
    group.count += 1;
    group.regions.add(row.region);
    group.customers.push(row);
  }

  const promosByGroup = new Map();
  for (const promo of data.promos) {
    for (const link of promo.groups) {
      if (region !== "ALL" && !link.regions.includes(region)) continue;
      if (!promosByGroup.has(link.group)) promosByGroup.set(link.group, []);
      promosByGroup.get(link.group).push(promo);
    }
  }

  return Array.from(map.values()).map((group) => {
    const ach = achievement(group.nov, group.l3m);
    return {
      ...group,
      regions: Array.from(group.regions),
      promos: promosByGroup.get(group.group) || [],
      budget: (data.budgets && data.budgets[normalizeKey(group.group)]) || null,
      ach,
      status: statusOf(ach),
    };
  });
}

function totalsOf(groups) {
  return groups.reduce(
    (acc, group) => ({
      avg2026: acc.avg2026 + group.avg2026,
      l3m: acc.l3m + group.l3m,
      nov: acc.nov + group.nov,
      count: acc.count + group.count,
      promos: acc.promos + group.promos.length,
      claim: acc.claim + (group.budget?.claim || 0),
      sisa: acc.sisa + (group.budget?.sisa || 0),
    }),
    { avg2026: 0, l3m: 0, nov: 0, count: 0, promos: 0, claim: 0, sisa: 0 }
  );
}

function currentGroups() {
  if (!state.data) return [];
  let groups = aggregateGroups(state.data, state.region);

  if (state.status !== "ALL") {
    groups = groups.filter((group) => group.status === state.status);
  }
  if (state.search.trim()) {
    const query = state.search.trim().toLowerCase();
    groups = groups.filter(
      (group) =>
        group.group.toLowerCase().includes(query) ||
        group.customers.some((c) => c.customer.toLowerCase().includes(query))
    );
  }

  const [key, direction] = state.sort.split(":");
  const valueOf = (group) => {
    if (key === "ach") return group.ach === null ? -Infinity : group.ach;
    if (key === "promos") return group.promos.length;
    if (key === "claim") return group.budget ? group.budget.claim : 0;
    if (key === "sisa") return group.budget ? group.budget.sisa : 0;
    if (key === "group") return group.group.toLowerCase();
    return group[key] ?? 0;
  };
  groups.sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    const comparison = typeof left === "string" ? left.localeCompare(right) : left - right;
    return direction === "asc" ? comparison : -comparison;
  });
  return groups;
}

/* -------------------------------------------------------------------------
   Rendering
   ------------------------------------------------------------------------- */
function renderKPIs(groups) {
  const totals = totalsOf(groups);
  const ach = achievement(totals.nov, totals.l3m);
  const status = statusOf(ach);

  $("kpiNov").textContent = money(totals.nov);
  $("kpiL3m").textContent = money(totals.l3m);
  $("kpiAvg26").textContent = money(totals.avg2026);
  $("kpiAch").textContent = ach === null ? "—" : percentText(ach);
  $("kpiAchStatus").textContent = `${STATUS_LABEL[status]} · Omzet Nov ÷ Average L3M`;

  const bar = $("kpiAchBar");
  bar.className = `progress-fill ${status}`;
  bar.style.width = `${Math.min(100, Math.max(0, ach || 0))}%`;
}

function renderFilterMeta(groups) {
  const totals = totalsOf(groups);
  $("filterMeta").innerHTML = `
    <span><b>${groups.length}</b> Customer Group</span>
    <span><b>${totals.count}</b> customer/account</span>
    <span><b>${state.data.promos.length}</b> promo terpetakan</span>
    <span><b>${money(totals.claim)}</b> claim masuk</span>
    <span><b>${money(totals.sisa)}</b> sisa budget</span>
    <span>Filter: <b>${state.region === "ALL" ? "Semua Region" : esc(state.region)}</b></span>`;
}

function budgetCell(value) {
  if (value === null || value === undefined) return '<span class="budget-none">—</span>';
  return `<span class="budget-value ${value < 0 ? "negative" : ""}">${money(value)}</span>`;
}

function detailRow(group) {
  const customers = group.customers
    .slice()
    .sort((a, b) => b.nov - a.nov)
    .map((c) => {
      const ach = achievement(c.nov, c.l3m);
      return `<tr>
        <td>${esc(c.customer)}</td>
        <td>${esc(c.region)}</td>
        <td class="num">${money(c.avg2026)}</td>
        <td class="num">${money(c.l3m)}</td>
        <td class="num">${money(c.nov)}</td>
        <td class="num">${percentText(ach)}</td>
      </tr>`;
    })
    .join("");

  const promoItems = group.promos.length
    ? group.promos
        .map(
          (promo) =>
            `<div class="promo-item">${esc(promo.name)}<small>${esc(promo.key)}</small></div>`
        )
        .join("")
    : '<div class="detail-note">Tidak ada promo yang terpetakan untuk group ini.</div>';

  const multiRegionNote =
    group.regions.length > 1
      ? `<div class="detail-note">Group ini memiliki account di ${group.regions.length} region: ${esc(group.regions.join(", "))}.</div>`
      : "";

  const view = state.detailViews[group.group] || "customer";

  return `<tr class="detail-row" data-group="${esc(group.group)}"><td colspan="9">
    <div class="detail-panel">
      <div class="detail-tabs">
        <button class="detail-tab ${view === "customer" ? "active" : ""}" data-view="customer" type="button">Customer / Account (${group.customers.length})</button>
        <button class="detail-tab ${view === "promo" ? "active" : ""}" data-view="promo" type="button">Promo Terkait (${group.promos.length})</button>
      </div>
      <div class="detail-view ${view === "customer" ? "" : "hidden"}" data-view="customer">
        <table class="detail-table">
          <thead><tr><th>Customer Name</th><th>Region</th><th class="num">Avg 2026</th><th class="num">Avg L3M</th><th class="num">Omzet Nov</th><th class="num">%</th></tr></thead>
          <tbody>${customers}</tbody>
        </table>
        ${multiRegionNote}
      </div>
      <div class="detail-view ${view === "promo" ? "" : "hidden"}" data-view="promo">
        <div class="promo-list">${promoItems}</div>
      </div>
    </div>
  </td></tr>`;
}

function renderTable(groups) {
  const body = $("groupTableBody");
  if (!groups.length) {
    body.innerHTML = '<tr><td colspan="9" class="empty-state">Tidak ada Customer Group yang sesuai filter.</td></tr>';
    updateSortButtons();
    return;
  }

  body.innerHTML = groups
    .map((group) => {
      const expanded = state.expanded.has(group.group);
      const regionLabel =
        group.regions.length === 1
          ? group.regions[0]
          : `${group.regions[0]} +${group.regions.length - 1}`;
      return `<tr class="group-row ${expanded ? "expanded" : ""}" data-group="${esc(group.group)}">
        <td>
          <div class="group-name">
            <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
            <span>${esc(group.group)}</span>
          </div>
        </td>
        <td><span class="region-pill ${group.regions.length > 1 ? "multi" : ""}">${esc(regionLabel)}</span></td>
        <td class="num">${money(group.avg2026)}</td>
        <td class="num">${money(group.l3m)}</td>
        <td class="num">${money(group.nov)}</td>
        <td class="num"><span class="badge ${group.status}">${percentText(group.ach)}</span></td>
        <td class="num">${budgetCell(group.budget?.claim)}</td>
        <td class="num">${budgetCell(group.budget?.sisa)}</td>
        <td class="num"><span class="promo-count ${group.promos.length ? "" : "zero"}"><b>${group.promos.length}</b> promo</span></td>
      </tr>${expanded ? detailRow(group) : ""}`;
    })
    .join("");
  updateSortButtons();
}

function updateSortButtons() {
  const [activeKey, activeDirection] = state.sort.split(":");
  document.querySelectorAll(".sort-btn").forEach((button) => {
    const key = button.dataset.sort;
    const active = key === activeKey;
    const arrow = active ? (activeDirection === "asc" ? "▲" : "▼") : "";
    button.classList.toggle("active", active);
    button.innerHTML = `${button.textContent.replace(/\s*[▲▼]$/, "").trim()} <span class="arrow">${arrow}</span>`;
  });
}

function renderRegionBars() {
  const byRegion = new Map();
  for (const row of state.data.rows) {
    byRegion.set(row.region, (byRegion.get(row.region) || 0) + row.nov);
  }
  const max = Math.max(1, ...byRegion.values());

  $("regionBars").innerHTML = state.data.regions
    .map((region) => {
      const value = byRegion.get(region) || 0;
      const width = Math.max(0, value) / max * 100;
      return `<div class="region-row ${state.region === region ? "selected" : ""}" data-region="${esc(region)}" title="Klik untuk filter ${esc(region)}">
        <div class="region-row-top">
          <span class="region-name">${esc(region)}</span>
          <span class="region-value">${money(value)}</span>
        </div>
        <div class="region-track"><div class="region-fill" style="width:${width}%"></div></div>
      </div>`;
    })
    .join("");
}

function visiblePromos() {
  return state.data.promos.filter(
    (promo) =>
      state.region === "ALL" ||
      promo.groups.some((link) => link.regions.includes(state.region))
  );
}

function renderPromoCard() {
  const promos = visiblePromos();
  $("promoTotal").textContent = promos.length;

  const counts = new Map();
  for (const promo of promos) {
    for (const link of promo.groups) {
      if (state.region !== "ALL" && !link.regions.includes(state.region)) continue;
      counts.set(link.group, (counts.get(link.group) || 0) + 1);
    }
  }
  const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = Math.max(1, ...top.map((entry) => entry[1]));

  $("promoTop").innerHTML = top.length
    ? top
        .map(
          ([name, count]) => `<div class="promo-top-row">
            <span class="promo-top-name" title="${esc(name)}">${esc(name)}</span>
            <span class="promo-top-count">${count} promo</span>
            <div class="promo-top-track"><div class="promo-top-fill" style="width:${count / max * 100}%"></div></div>
          </div>`
        )
        .join("")
    : '<div class="detail-note">Belum ada promo terpetakan pada filter ini.</div>';
}

function renderChart(groups) {
  const metric = state.chartMetric;
  const top = groups
    .slice()
    .sort((a, b) => {
      const left = metric === "ach" ? (a.ach ?? -Infinity) : a[metric];
      const right = metric === "ach" ? (b.ach ?? -Infinity) : b[metric];
      return right - left;
    })
    .slice(0, 10);

  if (!top.length) {
    $("chartRows").innerHTML = '<div class="promo-empty">Tidak ada data untuk ditampilkan.</div>';
    return;
  }

  const max = Math.max(1, ...top.flatMap((group) => [group.l3m, group.nov]));
  $("chartRows").innerHTML = top
    .map((group) => {
      const baseWidth = Math.max(0, group.l3m) / max * 100;
      const novWidth = Math.max(0, group.nov) / max * 100;
      return `<div class="chart-row">
        <div class="chart-label" title="${esc(group.group)}">${esc(group.group)}</div>
        <div class="chart-bars">
          <div class="chart-bar-wrap"><div class="chart-bar base" style="width:${baseWidth}%"></div></div>
          <div class="chart-bar-wrap"><div class="chart-bar nov" style="width:${novWidth}%"></div></div>
        </div>
        <div class="chart-ach ${group.status}">${percentText(group.ach)}</div>
      </div>`;
    })
    .join("");
}

/* -------------------------------------------------------------------------
   SKU page
   ------------------------------------------------------------------------- */
const SKU_COLORS = [
  "#63a4ff", "#35d2a0", "#f6c453", "#ff7b85", "#9b8cff",
  "#4fd0e0", "#ff9f68", "#7ed957", "#ff6fb5", "#5c8dff",
  "#d4a5ff", "#8de0a8",
];

function compactMoney(value) {
  const absolute = Math.abs(value || 0);
  if (absolute >= 1e9) return `${(value / 1e9).toFixed(2).replace(".", ",")} M`;
  if (absolute >= 1e6) return `${(value / 1e6).toFixed(1).replace(".", ",")} Jt`;
  if (absolute >= 1e3) return `${(value / 1e3).toFixed(0)} Rb`;
  return money(value);
}

function currentSkuItems() {
  if (!state.sku) return [];
  const query = state.skuSearch.trim().toLowerCase();
  const totals = new Map();
  for (const row of state.sku.rows) {
    if (state.skuGroup !== "ALL" && row.group !== state.skuGroup) continue;
    if (query && !row.sku.toLowerCase().includes(query)) continue;
    totals.set(row.sku, (totals.get(row.sku) || 0) + row.nov);
  }

  const items = Array.from(totals, ([sku, nov]) => ({ sku, nov }));
  const [key, direction] = state.skuSort.split(":");
  items.sort((a, b) => {
    const result = key === "sku"
      ? a.sku.localeCompare(b.sku)
      : a.nov - b.nov;
    return direction === "asc" ? result : -result;
  });
  return items;
}

function renderSkuTable(items, total) {
  const maxShare = Math.max(1, ...items.map((item) => total ? item.nov / total : 0));
  $("skuTableBody").innerHTML = items.length
    ? items
        .map((item) => {
          const share = total ? item.nov / total : 0;
          const width = share / maxShare * 100;
          return `<tr>
            <td>${esc(item.sku)}</td>
            <td class="num">${money(item.nov)}</td>
            <td class="num"><span class="sku-share">
              <span class="sku-share-track"><span class="sku-share-fill" style="width:${width}%"></span></span>
              <b>${(share * 100).toFixed(1)}%</b>
            </span></td>
          </tr>`;
        })
        .join("")
    : '<tr><td colspan="3" class="empty-state">Tidak ada SKU yang sesuai filter.</td></tr>';
}

function renderSkuPie(items) {
  const canvas = $("skuPie");
  const total = items.reduce((sum, item) => sum + item.nov, 0);
  if (!total) {
    const context = canvas.getContext("2d");
    if (canvas.width && canvas.height) context.clearRect(0, 0, canvas.width, canvas.height);
    $("skuLegend").innerHTML = '<div class="promo-empty">Tidak ada data untuk ditampilkan.</div>';
    return;
  }

  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);

  const centerX = rect.width / 2;
  const centerY = rect.height / 2;
  const radius = Math.min(rect.width, rect.height) / 2 - 14;
  const inner = radius * 0.57;
  let angle = -Math.PI / 2;

  items.forEach((item, index) => {
    const slice = item.nov / total * Math.PI * 2;
    context.beginPath();
    context.moveTo(centerX, centerY);
    context.arc(centerX, centerY, radius, angle, angle + slice);
    context.closePath();
    context.fillStyle = SKU_COLORS[index % SKU_COLORS.length];
    context.fill();
    angle += slice;
  });

  context.globalCompositeOperation = "destination-out";
  context.beginPath();
  context.arc(centerX, centerY, inner, 0, Math.PI * 2);
  context.fill();
  context.globalCompositeOperation = "source-over";
  context.strokeStyle = "rgba(255, 255, 255, 0.35)";
  context.lineWidth = 1;
  context.beginPath();
  context.arc(centerX, centerY, inner, 0, Math.PI * 2);
  context.stroke();

  context.textAlign = "center";
  context.fillStyle = "#eaf1ff";
  context.font = '650 10px Inter, system-ui, sans-serif';
  context.fillText("TOTAL OMZET NOV", centerX, centerY - 12);
  context.font = '750 17px Inter, system-ui, sans-serif';
  context.fillText(compactMoney(total), centerX, centerY + 13);
  context.fillStyle = "#9bb8ec";
  context.font = '500 10px Inter, system-ui, sans-serif';
  context.fillText(`${items.length} SKU`, centerX, centerY + 30);

  $("skuLegend").innerHTML = items
    .map((item, index) => {
      const color = SKU_COLORS[index % SKU_COLORS.length];
      const share = item.nov / total * 100;
      return `<div class="pie-legend-row">
        <i class="pie-legend-swatch" style="background:${color}"></i>
        <span class="pie-legend-name" title="${esc(item.sku)}">${esc(item.sku)}</span>
        <span class="pie-legend-value">${share.toFixed(1)}% · ${money(item.nov)}</span>
      </div>`;
    })
    .join("");
}

function renderSku() {
  if (!state.sku) return;
  const items = currentSkuItems();
  const total = items.reduce((sum, item) => sum + item.nov, 0);
  const groupLabel = state.skuGroup === "ALL"
    ? "Semua Customer Group"
    : state.skuGroup;

  $("skuMeta").innerHTML = `
    <span><b>${items.length}</b> SKU</span>
    <span><b>${money(total)}</b> omzet November</span>
    <span>Filter: <b>${esc(groupLabel)}</b></span>`;
  $("skuTableNote").textContent = `${groupLabel} · ${items.length} SKU dari sheet “By SKU”`;
  $("skuChartNote").textContent = `Kontribusi omzet November · ${groupLabel}`;
  renderSkuTable(items, total);
  renderSkuPie(items);
}

function setPage(page) {
  state.page = page;
  document.querySelectorAll(".page-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
  });
  $("pageGroup").classList.toggle("hidden", page !== "group");
  $("pageSku").classList.toggle("hidden", page !== "sku");
  if (page === "sku") {
    renderSku();
    requestAnimationFrame(() => renderSkuPie(currentSkuItems()));
  }
}

function renderAll() {
  if (!state.data) return;
  const groups = currentGroups();
  renderKPIs(groups);
  renderFilterMeta(groups);
  renderTable(groups);
  renderRegionBars();
  renderPromoCard();
  renderChart(groups);
}

/* -------------------------------------------------------------------------
   Promo modal
   ------------------------------------------------------------------------- */
function promoItemsForModal() {
  const mapped = state.data.promos.map((promo) => ({ ...promo, unmatched: false }));
  const unmatched = state.data.unmatched_promos.map((promo) => ({
    ...promo, groups: [], unmatched: true,
  }));
  return mapped.concat(unmatched).filter((promo) => {
    if (state.region === "ALL") return true;
    if (promo.unmatched) return false;
    return promo.groups.some((link) => link.regions.includes(state.region));
  });
}

function renderPromoModal() {
  const query = $("promoSearch").value.trim().toLowerCase();
  const items = promoItemsForModal().filter((promo) => {
    if (!query) return true;
    return (
      promo.name.toLowerCase().includes(query) ||
      promo.key.toLowerCase().includes(query) ||
      promo.groups.some((link) => link.group.toLowerCase().includes(query))
    );
  });

  $("promoModalMeta").textContent =
    `${items.length} promo · ${state.region === "ALL" ? "Semua Region" : state.region}`;

  if (!items.length) {
    $("promoList").innerHTML = '<div class="promo-empty">Tidak ada promo yang cocok.</div>';
    return;
  }

  $("promoList").innerHTML = `<table class="promo-table">
    <thead><tr><th>Customer / Group</th><th>Nama Promo</th><th>Region</th></tr></thead>
    <tbody>${items
      .map((promo) => {
        const keys = promo.groups.length
          ? promo.groups.map((link) => link.group).join(", ")
          : promo.key;
        const regions = promo.groups
          .flatMap((link) => link.regions)
          .filter((value, index, array) => array.indexOf(value) === index)
          .join(", ");
        return `<tr>
          <td class="promo-key-cell">${esc(keys)}</td>
          <td class="promo-name-cell">${esc(promo.name)}</td>
          <td class="promo-region-cell">${esc(regions || "—")}</td>
        </tr>`;
      })
      .join("")}</tbody>
  </table>`;
}

function openPromoModal() {
  $("promoModal").classList.remove("hidden");
  renderPromoModal();
  $("promoSearch").focus();
}
function closePromoModal() {
  $("promoModal").classList.add("hidden");
}

/* -------------------------------------------------------------------------
   Data loading
   ------------------------------------------------------------------------- */
function showAlert(message, kind = "warning") {
  $("alertBox").textContent = message;
  $("alertBox").className = `alert ${kind === "error" ? "error" : ""}`;
}
function hideAlert() {
  $("alertBox").className = "alert hidden";
  $("alertBox").textContent = "";
}

async function loadData(force = false) {
  if (state.loading) return;
  state.loading = true;
  const button = $("refreshBtn");
  const tableScroll = document.querySelector(".table-wrap")?.scrollTop || 0;
  button.disabled = true;
  button.classList.add("is-loading");

  try {
    const response = await fetch(force ? "/api/data?force=1" : "/api/data", {
      cache: "no-store",
    });
    const payload = await response.json();
    if (!payload.ok) throw new Error(payload.error || "Gagal memuat data dari server.");

    state.data = payload;
    if (force) state.expanded.clear();

    const regionSelect = $("regionFilter");
    regionSelect.innerHTML =
      '<option value="ALL">Semua Region</option>' +
      payload.regions.map((region) => `<option value="${esc(region)}">${esc(region)}</option>`).join("");
    regionSelect.value = state.region;

    $("sourceDate").textContent = payload.source_date;
    $("fetchedAt").textContent = `Diambil ${timeFormatter.format(new Date(payload.fetched_at))}`;
    renderAll();
    const tableWrap = document.querySelector(".table-wrap");
    if (tableWrap) tableWrap.scrollTop = tableScroll;

    if (payload.stale) {
      showAlert(
        `Gagal mengambil data terbaru (${payload.error || "jaringan"}). Menampilkan data tersimpan dari ${timeFormatter.format(new Date(payload.fetched_at))}.`
      );
    } else {
      hideAlert();
    }
  } catch (error) {
    showAlert(
      state.data
        ? `Gagal memuat data terbaru: ${error.message}. Data sebelumnya tetap ditampilkan.`
        : `Gagal memuat data: ${error.message}. Pastikan server.py berjalan dan komputer terhubung internet.`,
      "error"
    );
    if (!state.data) {
      $("groupTableBody").innerHTML = '<tr><td colspan="9" class="empty-state">Data belum tersedia.</td></tr>';
    }
  } finally {
    state.loading = false;
    button.disabled = false;
    button.classList.remove("is-loading");
  }
}

async function loadSkuData(force = false) {
  if (state.skuLoading) return;
  state.skuLoading = true;
  try {
    const response = await fetch(force ? "/api/sku?force=1" : "/api/sku", {
      cache: "no-store",
    });
    const payload = await response.json();
    if (!payload.ok) throw new Error(payload.error || "Gagal memuat data SKU.");

    state.sku = payload;
    const select = $("skuGroupFilter");
    select.innerHTML =
      '<option value="ALL">Semua Customer Group</option>' +
      payload.groups.map((group) => `<option value="${esc(group)}">${esc(group)}</option>`).join("");
    select.value = state.skuGroup;
    renderSku();
    if (payload.stale) {
      $("skuMeta").textContent = `Data SKU terakhir dipakai (${payload.error || "jaringan"}).`;
    }
  } catch (error) {
    state.sku = null;
    $("skuMeta").textContent = `Gagal memuat data SKU: ${error.message}`;
    $("skuTableBody").innerHTML = '<tr><td colspan="3" class="empty-state">Data SKU belum tersedia.</td></tr>';
    $("skuLegend").innerHTML = '<div class="promo-empty">Data SKU belum tersedia.</div>';
  } finally {
    state.skuLoading = false;
  }
}

/* -------------------------------------------------------------------------
   Events
   ------------------------------------------------------------------------- */
function bindEvents() {
  $("refreshBtn").addEventListener("click", () => {
    loadData(true);
    loadSkuData(true);
  });

  document.querySelectorAll(".page-tab").forEach((button) => {
    button.addEventListener("click", () => setPage(button.dataset.page));
  });

  $("skuGroupFilter").addEventListener("change", (event) => {
    state.skuGroup = event.target.value;
    renderSku();
  });
  $("skuSearch").addEventListener("input", (event) => {
    state.skuSearch = event.target.value;
    renderSku();
  });
  $("skuSort").addEventListener("change", (event) => {
    state.skuSort = event.target.value;
    renderSku();
  });
  $("skuResetBtn").addEventListener("click", () => {
    state.skuGroup = "ALL";
    state.skuSearch = "";
    state.skuSort = "nov:desc";
    $("skuGroupFilter").value = "ALL";
    $("skuSearch").value = "";
    $("skuSort").value = "nov:desc";
    renderSku();
  });
  window.addEventListener("resize", () => {
    if (state.page === "sku" && state.sku) renderSkuPie(currentSkuItems());
  });

  $("regionFilter").addEventListener("change", (event) => {
    state.region = event.target.value;
    state.expanded.clear();
    renderAll();
  });
  $("statusFilter").addEventListener("change", (event) => {
    state.status = event.target.value;
    renderAll();
  });
  $("searchInput").addEventListener("input", (event) => {
    state.search = event.target.value;
    renderAll();
  });
  $("sortSelect").addEventListener("change", (event) => {
    state.sort = event.target.value;
    renderAll();
  });
  $("chartMetric").addEventListener("change", (event) => {
    state.chartMetric = event.target.value;
    renderChart(currentGroups());
  });
  $("resetBtn").addEventListener("click", () => {
    state.region = "ALL";
    state.status = "ALL";
    state.search = "";
    state.sort = "nov:desc";
    state.expanded.clear();
    $("regionFilter").value = "ALL";
    $("statusFilter").value = "ALL";
    $("searchInput").value = "";
    $("sortSelect").value = "nov:desc";
    renderAll();
  });

  $("groupTableBody").addEventListener("click", (event) => {
    const tab = event.target.closest(".detail-tab");
    if (tab) {
      const detail = tab.closest(".detail-row");
      if (!detail) return;
      const group = detail.dataset.group;
      const view = tab.dataset.view;
      state.detailViews[group] = view;
      detail.querySelectorAll(".detail-tab").forEach((button) => {
        button.classList.toggle("active", button.dataset.view === view);
      });
      detail.querySelectorAll(".detail-view").forEach((panel) => {
        panel.classList.toggle("hidden", panel.dataset.view !== view);
      });
      return;
    }

    const row = event.target.closest(".group-row");
    if (!row) return;
    const group = row.dataset.group;
    if (state.expanded.has(group)) state.expanded.delete(group);
    else state.expanded.add(group);
    renderTable(currentGroups());
  });

  document.querySelector(".data-table thead").addEventListener("click", (event) => {
    const button = event.target.closest(".sort-btn");
    if (!button) return;
    const key = button.dataset.sort;
    const [currentKey, currentDirection] = state.sort.split(":");
    const direction = currentKey === key && currentDirection === "desc" ? "asc" : "desc";
    state.sort = `${key}:${direction}`;
    const select = $("sortSelect");
    if (Array.from(select.options).some((option) => option.value === state.sort)) {
      select.value = state.sort;
    }
    renderAll();
  });

  $("regionBars").addEventListener("click", (event) => {
    const row = event.target.closest(".region-row");
    if (!row) return;
    state.region = state.region === row.dataset.region ? "ALL" : row.dataset.region;
    $("regionFilter").value = state.region;
    state.expanded.clear();
    renderAll();
  });

  $("openPromoBtn").addEventListener("click", openPromoModal);
  $("closePromoBtn").addEventListener("click", closePromoModal);
  document.querySelector("[data-close-modal]").addEventListener("click", closePromoModal);
  $("promoSearch").addEventListener("input", renderPromoModal);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("promoModal").classList.contains("hidden")) closePromoModal();
  });
}

bindEvents();
loadData();
loadSkuData();
// Live update: ambil data terbaru tiap 30 detik (server cache maks. 15 detik).
setInterval(() => {
  loadData(false);
  loadSkuData(false);
}, 30 * 1000);
