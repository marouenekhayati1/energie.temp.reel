const SHEET_URL = "https://script.google.com/macros/s/AKfycbxgVFzzWT53WJPDxcmZKrvbUSmo-wzXG8vO-yMdreprBXsVoRoKwCOtwEP53F2af8yeDQ/exec";

function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  let res = "";
  if (h > 0) res += h + "h ";
  if (m > 0 || h > 0) res += m + "m ";
  res += s + "s";
  return res;
}

function initStoppagesPage() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");

  const monthInput = document.getElementById("monthSelect");
  if (monthInput) {
    monthInput.value = `${year}-${month}`;
  }

  loadStoppagesData();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStoppagesPage);
} else {
  initStoppagesPage();
}

async function loadStoppagesData() {
  const monthInput = document.getElementById("monthSelect");
  if (!monthInput || !monthInput.value) return;

  const month = monthInput.value;
  const g1Body = document.getElementById("g1TableBody");
  const g2Body = document.getElementById("g2TableBody");

  if (g1Body) g1Body.innerHTML = '<tr><td colspan="6" style="text-align:center;">Chargement...</td></tr>';
  if (g2Body) g2Body.innerHTML = '<tr><td colspan="6" style="text-align:center;">Chargement...</td></tr>';

  const url = `${SHEET_URL}?action=stoppages&month=${encodeURIComponent(month)}&_t=${Date.now()}`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json.ok || !Array.isArray(json.data)) throw new Error(json.error || "Données d'arrêts indisponibles");

    displayStoppages(json.data);
  } catch (err) {
    console.error("Erreur arrêts :", err);
    if (g1Body) g1Body.innerHTML = `<tr><td colspan="6" style="color:#ef4444; text-align:center;">❌ ${err.message}</td></tr>`;
    if (g2Body) g2Body.innerHTML = `<tr><td colspan="6" style="color:#ef4444; text-align:center;">❌ ${err.message}</td></tr>`;
  }
}

function displayStoppages(stoppages) {
  const g1Stoppages = stoppages.filter(s => s.group === "G1");
  const g2Stoppages = stoppages.filter(s => s.group === "G2");

  renderStoppageTable("g1TableBody", g1Stoppages);
  renderStoppageTable("g2TableBody", g2Stoppages);
  updateStoppageTotals("g1TotShort", "g1TotLong", g1Stoppages);
  updateStoppageTotals("g2TotShort", "g2TotLong", g2Stoppages);
}

function renderStoppageTable(elementId, stoppages) {
  const tbody = document.getElementById(elementId);
  if (!tbody) return;
  tbody.innerHTML = "";

  if (stoppages.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:#94a3b8; text-align:center;">Aucun arrêt enregistré ce mois</td></tr>';
    return;
  }

  stoppages.forEach(s => {
    const tr = document.createElement("tr");
    const values = [
      s.date,
      s.start,
      s.end,
      formatDuration(s.durationSec)
    ];
    values.forEach(value => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });

    const typeCell = document.createElement("td");
    const typeBadge = document.createElement("span");
    typeBadge.className = `badge badge-${s.type.toLowerCase()}`;
    typeBadge.textContent = s.type;
    typeCell.appendChild(typeBadge);
    tr.appendChild(typeCell);

    const stateCell = document.createElement("td");
    stateCell.textContent = s.state === "open"
      ? `En cours au dernier relevé (${s.lastObservedTime})`
      : s.state === "interrupted" ? "Données interrompues" : "Terminé";
    tr.appendChild(stateCell);
    tbody.appendChild(tr);
  });
}

function updateStoppageTotals(shortId, longId, stoppages) {
  let countShort = 0, durShort = 0, countLong = 0, durLong = 0;
  stoppages.forEach(s => {
    if (s.type === "Court") { countShort++; durShort += s.durationSec; }
    else { countLong++; durLong += s.durationSec; }
  });

  const shortEl = document.getElementById(shortId);
  const longEl = document.getElementById(longId);
  if (shortEl) shortEl.innerText = `${countShort} (${formatDuration(durShort)})`;
  if (longEl) longEl.innerText = `${countLong} (${formatDuration(durLong)})`;
}
