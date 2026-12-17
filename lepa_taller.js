// #region 1. CONFIGURACIÓN Y PALETAS DE LEPA (COMPATIBLE CON PREPIKING)
const FMT_MXN = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});

const CACHE_CLIMA_KEY = "lepa_cache_clima_v1";
const AVATAR_ESTILO_KEY = "lepa_paleta_caricatura_v2";
const SILENCIO_KEY = "lepa_taller_silencio_hasta";
const ESCONDIDO_KEY = "lepa_taller_escondido";

const PALETAS_LEPA = {
    rosita: {
        id: "rosita", nombre: "Rosita",
        piel: "#ffd2e0", sombra: "#f5acc4", panza: "#fff4f8",
        branquia: "#ff5c8d", branquiaTip: "#db396c", mejilla: "#ff7aa8", aleta: "#ffb8cf"
    },
    dorado: {
        id: "dorado", nombre: "Dorado",
        piel: "#ffe79e", sombra: "#f2c863", panza: "#fff9e6",
        branquia: "#ff9b19", branquiaTip: "#d97200", mejilla: "#ff8fa3", aleta: "#ffd56b"
    },
    lavanda: {
        id: "lavanda", nombre: "Lavanda",
        piel: "#e5d4ff", sombra: "#c6a8f5", panza: "#f8f3ff",
        branquia: "#9966ff", branquiaTip: "#713de0", mejilla: "#ff8fab", aleta: "#d4b8ff"
    },
    menta: {
        id: "menta", nombre: "Menta",
        piel: "#c5f3e6", sombra: "#94dec9", panza: "#effcf8",
        branquia: "#24b596", branquiaTip: "#168a71", mejilla: "#ff8fa3", aleta: "#aae9d6"
    }
};

let cfg = { rol: "", nombre: "Taller", esJefe: false, onNavegar: null, onAbrirMensajes: null, onAbrirGuia: null };
let datosActuales = null;
let clima = { temp: null, viento: 0, texto: "Coatzacoalcos, Ver.", esCalor: false, esNorte: false, esLluvia: false };
let paletaActual = localStorage.getItem(AVATAR_ESTILO_KEY) || "rosita";
if (!PALETAS_LEPA[paletaActual]) paletaActual = "rosita";

let tabActiva = "resumen";
let alertaDescartadaKey = "";
let escondido = localStorage.getItem(ESCONDIDO_KEY) === "1";
let ui = null;
let timerClima = null;

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function estaSilenciada() {
    const hasta = parseInt(localStorage.getItem(SILENCIO_KEY) || "0", 10);
    return Date.now() < hasta;
}
// #endregion

// #region 2. SVG DEL AJOLOTE LEPA (MISMO ARTE DE PREPIKING)
function generarSvgLepa(modo = "normal", tam = 84, paletaId = paletaActual, cuerpoCompleto = true) {
    const p = PALETAS_LEPA[paletaId] || PALETAS_LEPA.rosita;
    const ink = "#3a2630";

    let ojos = `
        <circle cx="45" cy="49" r="6.6" fill="#261921"/>
        <circle cx="42.8" cy="46.4" r="2.5" fill="#ffffff"/>
        <circle cx="47.3" cy="51.4" r="1.2" fill="#ffffff"/>
        <circle cx="75" cy="49" r="6.6" fill="#261921"/>
        <circle cx="72.8" cy="46.4" r="2.5" fill="#ffffff"/>
        <circle cx="77.3" cy="51.4" r="1.2" fill="#ffffff"/>
    `;
    let boca = `<path d="M53.5 56.5 Q56.8 60.5 60 57.5 Q63.2 60.5 66.5 56.5" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
    let extra = "";
    let bufanda = "";

    if (modo === "saludar" || modo === "exito") {
        ojos = `
            <path d="M39 50 Q45 43.5 51 50" stroke="#261921" stroke-width="3" stroke-linecap="round" fill="none"/>
            <path d="M69 50 Q75 43.5 81 50" stroke="#261921" stroke-width="3" stroke-linecap="round" fill="none"/>
        `;
        boca = `
            <path d="M52 55.5 Q60 65.5 68 55.5 Z" fill="#e85d75" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
            <ellipse cx="60" cy="60.5" rx="4.2" ry="2.2" fill="#ff9eb0"/>
        `;
        if (modo === "exito") {
            extra = `<path d="M98 11 L100 16 L105 18 L100 20 L98 25 L96 20 L91 18 L96 16 Z" fill="#ffb703" stroke="${ink}" stroke-width="1.2"/>`;
        }
    } else if (modo === "alerta") {
        ojos = `
            <circle cx="45" cy="50" r="6.8" fill="#261921"/>
            <circle cx="43.2" cy="47.5" r="2.4" fill="#ffffff"/>
            <circle cx="75" cy="50" r="6.8" fill="#261921"/>
            <circle cx="73.2" cy="47.5" r="2.4" fill="#ffffff"/>
            <path d="M37 40.5 L51 43.5" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>
            <path d="M83 40.5 L69 43.5" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>
        `;
        boca = `<ellipse cx="60" cy="59.5" rx="4.5" ry="5.2" fill="#e85d75" stroke="${ink}" stroke-width="2.2"/>`;
        extra = `
            <circle cx="98" cy="18" r="10.5" fill="#b83227" stroke="#ffffff" stroke-width="2"/>
            <text x="98" y="22.8" text-anchor="middle" font-size="14" font-weight="900" fill="#ffffff">!</text>
        `;
    } else if (modo === "calor") {
        ojos = `
            <rect x="35" y="42.5" width="21" height="13.5" rx="4.5" fill="#1e1b22" stroke="${ink}" stroke-width="2"/>
            <rect x="64" y="42.5" width="21" height="13.5" rx="4.5" fill="#1e1b22" stroke="${ink}" stroke-width="2"/>
            <path d="M56 48 Q60 46 64 48" stroke="${ink}" stroke-width="2.4" fill="none"/>
            <line x1="39" y1="46.5" x2="46" y2="46.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
            <line x1="68" y1="46.5" x2="75" y2="46.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
        `;
        boca = `<path d="M53 59 Q60 64 67 58" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;
    } else if (modo === "norte") {
        bufanda = `
            <path d="M36 73 Q60 82 84 73 L82 82 Q60 90 38 82 Z" fill="#1d4ed8" stroke="${ink}" stroke-width="2"/>
            <path d="M74 79 L87 92 L78 96 L69 83 Z" fill="#3b82f6" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
        `;
    }

    const vista = cuerpoCompleto ? "0 0 120 128" : "6 12 108 76";
    const alto = cuerpoCompleto ? Math.round((tam * 128) / 120) : Math.round((tam * 76) / 108);

    const cuerpo = cuerpoCompleto ? `
        <ellipse cx="60" cy="121" rx="25" ry="5" fill="#261921" opacity="0.14"/>
        <path d="M76 96 C97 96, 113 84, 113 69 C113 61, 104 62, 99 71 C95 79, 87 86, 76 87 Z" fill="${p.aleta}" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round"/>
        <ellipse cx="47" cy="112" rx="10.5" ry="8" fill="${p.sombra}" stroke="${ink}" stroke-width="2.5"/>
        <ellipse cx="73" cy="112" rx="10.5" ry="8" fill="${p.piel}" stroke="${ink}" stroke-width="2.5"/>
        <path d="M35 72 C32 97, 41 112, 60 112 C79 112, 88 97, 85 72 Z" fill="${p.piel}" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round"/>
        <ellipse cx="60" cy="95" rx="16" ry="13" fill="${p.panza}"/>
        ${bufanda}
        <path d="M38 78 C24 81, 21 92, 30 95 C36 97, 41 91, 41 84" fill="${p.piel}" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M82 78 C96 81, 99 92, 90 95 C84 97, 79 91, 79 84" fill="${p.piel}" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    ` : "";

    return `
        <svg viewBox="${vista}" width="${tam}" height="${alto}" aria-hidden="true">
            ${cuerpo}
            <path d="M29 36 C15 24, 10 31, 22 41" fill="${p.branquia}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M25 46 C8 42, 7 52, 23 53" fill="${p.branquia}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M28 57 C14 59, 15 68, 29 63" fill="${p.branquiaTip}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M91 36 C105 24, 110 31, 98 41" fill="${p.branquia}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M95 46 C112 42, 113 52, 97 53" fill="${p.branquia}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M92 57 C106 59, 105 68, 91 63" fill="${p.branquiaTip}" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            <ellipse cx="60" cy="49" rx="35.5" ry="29.5" fill="${p.piel}" stroke="${ink}" stroke-width="2.7"/>
            <path d="M31 60 C39 73, 81 73, 89 60 C80 76, 40 76, 31 60 Z" fill="${p.sombra}" opacity="0.55"/>
            <ellipse cx="48" cy="29" rx="11" ry="4.6" fill="#ffffff" opacity="0.5" transform="rotate(-10 48 29)"/>
            <ellipse cx="34" cy="56.5" rx="5.5" ry="3.2" fill="${p.mejilla}" opacity="0.72"/>
            <ellipse cx="86" cy="56.5" rx="5.5" ry="3.2" fill="${p.mejilla}" opacity="0.72"/>
            ${ojos}
            ${boca}
            ${extra}
        </svg>
    `;
}

function generarSvgOrejas(paletaId = paletaActual) {
    const p = PALETAS_LEPA[paletaId] || PALETAS_LEPA.rosita;
    const ink = "#3a2630";
    return `
        <svg viewBox="0 0 80 44" width="54" height="30" aria-hidden="true">
            <path d="M18 24 C6 14, 4 22, 15 30" fill="${p.branquia}" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M62 24 C74 14, 76 22, 65 30" fill="${p.branquia}" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M14 44 C15 16, 65 16, 66 44 Z" fill="${p.piel}" stroke="${ink}" stroke-width="2.5"/>
            <circle cx="30" cy="33" r="3.6" fill="#261921"/><circle cx="28.8" cy="31.7" r="1.3" fill="#ffffff"/>
            <circle cx="50" cy="33" r="3.6" fill="#261921"/><circle cx="48.8" cy="31.7" r="1.3" fill="#ffffff"/>
            <ellipse cx="22" cy="38" rx="3.4" ry="2" fill="${p.mejilla}" opacity="0.75"/>
            <ellipse cx="58" cy="38" rx="3.4" ry="2" fill="${p.mejilla}" opacity="0.75"/>
        </svg>
    `;
}
// #endregion

// #region 3. CLIMA DE COATZACOALCOS (CACHÉ 40 MIN)
async function consultarClima() {
    try {
        const raw = JSON.parse(localStorage.getItem(CACHE_CLIMA_KEY) || "null");
        if (raw?.ts && (Date.now() - raw.ts) < 40 * 60 * 1000 && raw.data) {
            clima = raw.data;
            refrescarUI();
            return;
        }
    } catch { /* sin caché */ }

    try {
        const res = await fetch("https://api.open-meteo.com/v1/forecast?latitude=18.1345&longitude=-94.4590&current_weather=true");
        if (!res.ok) return;
        const data = await res.json();
        const cw = data?.current_weather;
        if (!cw) return;
        const temp = Math.round(cw.temperature);
        const viento = Math.round(cw.windspeed || 0);
        const code = Number(cw.weathercode || 0);
        const esNorte = viento >= 35;
        const esLluvia = code >= 51;
        const esCalor = temp >= 31;

        let texto = `Coatzacoalcos ${temp}°C · Viento ${viento} km/h. Buen ritmo en bahía.`;
        if (esNorte) texto = `¡Norte en Coatza! ${temp}°C · Viento ${viento} km/h. Precaución en patios y rampas.`;
        else if (esLluvia) texto = `Lluvia en Coatza (${temp}°C). Revisa limpiaparabrisas y llantas en cada servicio.`;
        else if (esCalor) texto = `Calor fuerte en Coatza (${temp}°C). Mantente hidratado en bahía.`;

        clima = { temp, viento, code, texto, esCalor, esNorte, esLluvia };
        try { localStorage.setItem(CACHE_CLIMA_KEY, JSON.stringify({ ts: Date.now(), data: clima })); } catch { /* cuota */ }
        refrescarUI();
    } catch { /* sin red */ }
}
// #endregion

// #region 4. CONSTRUCCIÓN DE INTERFAZ Y MOTOR DE ALERTAS
function evaluarAlertaActual() {
    if (!datosActuales) return null;

    if (cfg.esJefe) {
        if (datosActuales.devueltos > 0) {
            return {
                key: `dev_${datosActuales.devueltos}`,
                urgente: true,
                badge: datosActuales.devueltos,
                texto: `<strong>${datosActuales.devueltos} unidad(es) devuelta(s)</strong> por técnico esperando reasignación en Recepción.`,
                accionTexto: "Ver Recepción",
                vistaDestino: "recepcion"
            };
        }
        if (datosActuales.espera > 0) {
            return {
                key: `esp_${datosActuales.espera}`,
                urgente: false,
                badge: datosActuales.espera,
                texto: `Tienes <strong>${datosActuales.espera} unidad(es) en espera</strong> listas para asignar a bahía.`,
                accionTexto: "Ir a Recepción",
                vistaDestino: "recepcion"
            };
        }
        return null;
    }

    // Perfil Técnico
    if (datosActuales.porAceptar > 0) {
        return {
            key: `asig_${datosActuales.porAceptar}`,
            urgente: true,
            badge: datosActuales.porAceptar,
            texto: `¡Ey ${esc(cfg.nombre)}! Tienes <strong>${datosActuales.porAceptar} unidad(es) nueva(s)</strong> esperando que aceptes en bahía.`,
            accionTexto: "Ver Bahías",
            vistaDestino: "bahias"
        };
    }

    if (datosActuales.corteAnteriorPorPagar && datosActuales.corteAnteriorPorPagar.monto > 0) {
        const ant = datosActuales.corteAnteriorPorPagar;
        return {
            key: `pago_${ant.id}_${Math.round(ant.monto)}`,
            urgente: false,
            badge: 0,
            texto: `Corte <strong>${esc(ant.etiquetaCorta)}</strong> cerrado: estimado <strong>${FMT_MXN.format(ant.monto)}</strong> (${ant.facturados} mant.). Pago: <strong>${esc(ant.pagoTexto)}</strong>.`,
            accionTexto: "Ver Destajo",
            vistaDestino: "destajo"
        };
    }

    if (datosActuales.corteActual && datosActuales.corteActual.facturados > 0) {
        const cur = datosActuales.corteActual;
        return {
            key: `cur_${cur.id}_${cur.facturados}`,
            urgente: false,
            badge: 0,
            texto: `Llevas <strong>${cur.facturados} mant. facturado(s)</strong> en este corte (${FMT_MXN.format(cur.monto)} est.). Pago: ${esc(cur.pagoTexto)}.`,
            accionTexto: "Ver Destajo",
            vistaDestino: "destajo"
        };
    }

    return null;
}

function resolverModo(alerta) {
    if (alerta?.urgente) return "alerta";
    if (datosActuales?.corteActual?.facturados > 0 && !cfg.esJefe) return "exito";
    if (clima.esNorte) return "norte";
    if (clima.esCalor) return "calor";
    return "normal";
}

function renderizarCuerpoPanel() {
    if (!ui?.tabBody) return;
    const d = datosActuales || {};
    const cur = d.corteActual || { etiquetaCorta: "Corte actual", pagoTexto: "-", facturados: 0, monto: 0, montoMto: 0, montoRep: 0, sinSabana: 0 };
    const ant = d.corteAnteriorPorPagar;

    if (tabActiva === "resumen") {
        if (cfg.esJefe) {
            ui.tabBody.innerHTML = `
                <div class="lepa-bloque">
                    <div class="lepa-label-mini">Pulso en tiempo real</div>
                    <div>En espera: <strong>${d.espera || 0}</strong> · Devueltos: <strong class="txt-err">${d.devueltos || 0}</strong></div>
                    <div>Por aceptar: <strong class="txt-info">${d.porAceptar || 0}</strong> · Trabajando: <strong class="txt-warn">${d.trabajando || 0}</strong></div>
                    <div>Terminados activos hoy: <strong class="txt-ok">${d.terminados || 0}</strong></div>
                </div>
                <div class="lepa-bloque">
                    <div class="lepa-label-mini">Destajo Equipo · ${esc(cur.etiquetaCorta)}</div>
                    <div class="lepa-monto-grande">${FMT_MXN.format(cur.monto || 0)}</div>
                    <div style="color:var(--texto-secundario); font-size:0.74rem; margin-top:2px;">
                        ${cur.facturados || 0} mant. facturados · Pago: <strong>${esc(cur.pagoTexto)}</strong>
                    </div>
                </div>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-pildora lepa-btn-full" data-lepa-nav="destajo">Ver Pago</button>
                    <button type="button" class="btn-oscuro lepa-btn-full" data-lepa-nav="juegos">Jugar</button>
                </div>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnMensajes">💬 Mensajes</button>
                    <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnGuia">¿Cómo funciona?</button>
                </div>
            `;
        } else {
            ui.tabBody.innerHTML = `
                <div class="lepa-bloque">
                    <div class="lepa-label-mini">Tu Corte Actual · ${esc(cur.etiquetaCorta)}</div>
                    <div class="lepa-monto-grande">${FMT_MXN.format(cur.monto || 0)}</div>
                    <div style="color:var(--texto-secundario); font-size:0.74rem; margin-top:3px;">
                        Mantenimientos facturados: <strong>${cur.facturados || 0}</strong>
                    </div>
                    <div style="color:var(--texto-secundario); font-size:0.74rem; margin-top:2px;">
                        Fecha de pago: <strong>${esc(cur.pagoTexto)}</strong>
                    </div>
                </div>
                ${ant ? `
                    <div class="lepa-bloque">
                        <div class="lepa-label-mini">Corte Anterior por Cobrar · ${esc(ant.etiquetaCorta)}</div>
                        <div><strong>${FMT_MXN.format(ant.monto || 0)}</strong> (${ant.facturados || 0} mant.)</div>
                        <div style="color:var(--color-ok); font-size:0.74rem; font-weight:700;">Se paga: ${esc(ant.pagoTexto)}</div>
                    </div>
                ` : ""}
                <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-pildora lepa-btn-full" data-lepa-nav="destajo">Mi Pago</button>
                    <button type="button" class="btn-oscuro lepa-btn-full" data-lepa-nav="juegos">Jugar</button>
                </div>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnMensajes">💬 Mensajes</button>
                    <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnGuia">¿Cómo funciona?</button>
                </div>
            `;
        }
        return;
    }

    if (tabActiva === "pulso") {
        const porTec = Array.isArray(d.resumenTecnicos) && d.resumenTecnicos.length > 0
            ? d.resumenTecnicos.map(t => `<div style="display:flex; justify-content:space-between; padding:3px 0; border-bottom:1px dashed var(--borde-suave);">
                <span><strong>${esc(t.nombre)}</strong> (${t.facturados} mant.)</span>
                <strong class="txt-ok">${FMT_MXN.format(t.monto)}</strong>
            </div>`).join("")
            : `<div style="color:var(--texto-secundario);">Sin mantenimientos facturados en este corte aún.</div>`;

        ui.tabBody.innerHTML = `
            <div class="lepa-bloque">
                <div class="lepa-label-mini">Clima · Coatzacoalcos</div>
                <div>${esc(clima.texto)}</div>
            </div>
            <div class="lepa-bloque">
                <div class="lepa-label-mini">${cfg.esJefe ? "Destajo por técnico (corte actual)" : "Desglose de tu Mano de Obra"}</div>
                ${cfg.esJefe ? porTec : `
                    <div>MO Mantenimiento: <strong>${FMT_MXN.format(cur.montoMto || 0)}</strong></div>
                    <div>MO Reparación / Adic.: <strong>${FMT_MXN.format(cur.montoRep || 0)}</strong></div>
                    ${cur.sinSabana > 0 ? `<div style="color:var(--color-warn); font-size:0.74rem; margin-top:4px;">${cur.sinSabana} factura(s) esperan actualización de Sábana.</div>` : ""}
                `}
            </div>
        `;
        return;
    }

    // Tab: Estilo y preferencias
    const silenciada = estaSilenciada();
    ui.tabBody.innerHTML = `
        <div class="lepa-bloque">
            <div class="lepa-label-mini">Color de Lepa</div>
            <div class="lepa-avatar-grid">
                ${Object.values(PALETAS_LEPA).map(p => `
                    <button type="button" class="lepa-avatar-opcion ${p.id === paletaActual ? "activo" : ""}" data-lepa-paleta="${p.id}">
                        ${generarSvgLepa("saludar", 38, p.id, false)}
                        <span>${p.nombre}</span>
                    </button>
                `).join("")}
            </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
            <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnSilencio">
                ${silenciada ? "Activar avisos de Lepa" : "Silenciar avisos por 2 horas"}
            </button>
            <button type="button" class="btn-pildora lepa-btn-full" id="lepaBtnEsconder">
                Esconder (dejar solo orejitas)
            </button>
        </div>
    `;
}

function refrescarUI() {
    if (!ui) return;
    const alerta = evaluarAlertaActual();
    const modo = resolverModo(alerta);

    ui.personajeSvg.innerHTML = generarSvgLepa(modo, 82, paletaActual, true);
    ui.headAvatar.innerHTML = generarSvgLepa(modo, 44, paletaActual, false);
    ui.llamadorSvg.innerHTML = generarSvgOrejas(paletaActual);

    const badgeCount = alerta?.badge || 0;
    ui.badge.textContent = badgeCount;
    ui.badge.classList.toggle("oculto", badgeCount === 0);
    ui.llamadorBadge.textContent = badgeCount;
    ui.llamadorBadge.classList.toggle("oculto", badgeCount === 0);

    ui.actor.classList.toggle("escondido", escondido);
    ui.llamador.classList.toggle("visible", escondido);

    // Globo de aviso
    const panelAbierto = !ui.panel.classList.contains("oculto");
    const mostrarGlobo = !escondido && !panelAbierto && !estaSilenciada() && alerta && alerta.key !== alertaDescartadaKey;
    ui.globo.classList.toggle("oculto", !mostrarGlobo);
    if (mostrarGlobo) {
        ui.globo.classList.toggle("urgente", Boolean(alerta.urgente));
        ui.globoTexto.innerHTML = alerta.texto;
        ui.globoAccion.textContent = alerta.accionTexto || "Ver";
        ui.globoAccion.dataset.lepaNav = alerta.vistaDestino || "destajo";
        ui.globoDescartar.dataset.key = alerta.key;
    }

    if (panelAbierto) {
        renderizarCuerpoPanel();
    }
}

function montarDomLepa() {
    const escenario = document.createElement("div");
    escenario.id = "lepaTallerRoot";
    escenario.className = "lepa-escenario";
    escenario.innerHTML = `
        <div class="lepa-actor" id="lepaActor">
            <div class="lepa-globo-comic oculto" id="lepaGlobo">
                <div class="lepa-globo-texto" id="lepaGloboTexto"></div>
                <div class="lepa-globo-acciones">
                    <button type="button" class="lepa-btn-mini" id="lepaGloboAccion">Ver</button>
                    <button type="button" class="lepa-btn-mini" id="lepaGloboOk">Listo</button>
                </div>
            </div>
            <button type="button" class="lepa-personaje" id="lepaPersonaje" title="Abrir asistente Lepa">
                <span id="lepaPersonajeSvg"></span>
                <span class="lepa-badge oculto" id="lepaBadge">0</span>
            </button>
        </div>

        <button type="button" class="lepa-llamador" id="lepaLlamador" title="Mostrar a Lepa">
            <span id="lepaLlamadorSvg"></span>
            <span class="lepa-badge oculto" id="lepaLlamadorBadge">0</span>
        </button>

        <section class="lepa-panel-interactivo oculto" id="lepaPanel" aria-label="Asistente Lepa Taller">
            <div class="lepa-panel-head">
                <div class="lepa-head-identidad">
                    <div class="lepa-head-avatar" id="lepaHeadAvatar"></div>
                    <div>
                        <div class="lepa-head-titulo">
                            <span>Lepa</span>
                            <span class="lepa-ia-pill">TALLER</span>
                        </div>
                        <div class="lepa-head-estado" id="lepaHeadEstado">Hyundai Coatzacoalcos</div>
                    </div>
                </div>
                <button type="button" class="btn-cerrar-x" id="lepaCerrarPanel" aria-label="Cerrar Lepa">✕</button>
            </div>

            <div class="lepa-tabs">
                <button type="button" class="lepa-tab activa" data-lepa-tab="resumen">${cfg.esJefe ? "Taller" : "Mi Corte"}</button>
                <button type="button" class="lepa-tab" data-lepa-tab="pulso">Pulso</button>
                <button type="button" class="lepa-tab" data-lepa-tab="estilo">Estilo</button>
            </div>

            <div class="lepa-tab-body" id="lepaTabBody"></div>
        </section>
    `;

    document.body.appendChild(escenario);

    ui = {
        root: escenario,
        actor: escenario.querySelector("#lepaActor"),
        personaje: escenario.querySelector("#lepaPersonaje"),
        personajeSvg: escenario.querySelector("#lepaPersonajeSvg"),
        badge: escenario.querySelector("#lepaBadge"),
        llamador: escenario.querySelector("#lepaLlamador"),
        llamadorSvg: escenario.querySelector("#lepaLlamadorSvg"),
        llamadorBadge: escenario.querySelector("#lepaLlamadorBadge"),
        globo: escenario.querySelector("#lepaGlobo"),
        globoTexto: escenario.querySelector("#lepaGloboTexto"),
        globoAccion: escenario.querySelector("#lepaGloboAccion"),
        globoDescartar: escenario.querySelector("#lepaGloboOk"),
        panel: escenario.querySelector("#lepaPanel"),
        headAvatar: escenario.querySelector("#lepaHeadAvatar"),
        headEstado: escenario.querySelector("#lepaHeadEstado"),
        tabBody: escenario.querySelector("#lepaTabBody")
    };

    ui.headEstado.textContent = `${cfg.nombre} · Hyundai Coatza`;

    ui.personaje.addEventListener("click", () => {
        const abrir = ui.panel.classList.contains("oculto");
        ui.panel.classList.toggle("oculto", !abrir);
        if (abrir) {
            ui.globo.classList.add("oculto");
            renderizarCuerpoPanel();
        }
    });

    ui.llamador.addEventListener("click", () => {
        escondido = false;
        try { localStorage.setItem(ESCONDIDO_KEY, "0"); } catch { /* noop */ }
        refrescarUI();
    });

    escenario.querySelector("#lepaCerrarPanel").addEventListener("click", () => {
        ui.panel.classList.add("oculto");
        refrescarUI();
    });

    ui.globoDescartar.addEventListener("click", () => {
        alertaDescartadaKey = ui.globoDescartar.dataset.key || "";
        ui.globo.classList.add("oculto");
    });

    escenario.addEventListener("click", (e) => {
        const navBtn = e.target.closest("[data-lepa-nav]");
        if (navBtn) {
            const vista = navBtn.dataset.lepaNav;
            ui.panel.classList.add("oculto");
            ui.globo.classList.add("oculto");
            if (typeof cfg.onNavegar === "function") cfg.onNavegar(vista);
            return;
        }

        const tabBtn = e.target.closest("[data-lepa-tab]");
        if (tabBtn) {
            tabActiva = tabBtn.dataset.lepaTab;
            escenario.querySelectorAll("[data-lepa-tab]").forEach(b => b.classList.toggle("activa", b === tabBtn));
            renderizarCuerpoPanel();
            return;
        }

        const palBtn = e.target.closest("[data-lepa-paleta]");
        if (palBtn) {
            const nueva = palBtn.dataset.lepaPaleta;
            if (PALETAS_LEPA[nueva]) {
                paletaActual = nueva;
                try { localStorage.setItem(AVATAR_ESTILO_KEY, nueva); } catch { /* noop */ }
                refrescarUI();
                renderizarCuerpoPanel();
            }
            return;
        }

        if (e.target.id === "lepaBtnSilencio") {
            if (estaSilenciada()) {
                localStorage.removeItem(SILENCIO_KEY);
            } else {
                localStorage.setItem(SILENCIO_KEY, String(Date.now() + 2 * 60 * 60 * 1000));
            }
            renderizarCuerpoPanel();
            refrescarUI();
            return;
        }

        if (e.target.id === "lepaBtnMensajes") {
            ui.panel.classList.add("oculto");
            if (typeof cfg.onAbrirMensajes === "function") cfg.onAbrirMensajes();
            return;
        }

        if (e.target.id === "lepaBtnGuia") {
            ui.panel.classList.add("oculto");
            if (typeof cfg.onAbrirGuia === "function") cfg.onAbrirGuia();
            return;
        }

        if (e.target.id === "lepaBtnEsconder") {
            escondido = true;
            try { localStorage.setItem(ESCONDIDO_KEY, "1"); } catch { /* noop */ }
            ui.panel.classList.add("oculto");
            refrescarUI();
        }
    });
}
// #endregion

// #region 5. API PÚBLICA
export function iniciarLepaTaller(opciones = {}) {
    destruirLepaTaller();
    cfg = {
        rol: opciones.rol || "",
        nombre: opciones.nombre || "Taller",
        esJefe: Boolean(opciones.esJefe),
        onNavegar: opciones.onNavegar || null,
        onAbrirMensajes: opciones.onAbrirMensajes || null,
        onAbrirGuia: opciones.onAbrirGuia || null
    };
    tabActiva = "resumen";
    alertaDescartadaKey = "";
    montarDomLepa();
    refrescarUI();
    consultarClima();
    timerClima = setInterval(consultarClima, 40 * 60 * 1000);
}

export function actualizarLepaTaller(datos) {
    datosActuales = datos || null;
    refrescarUI();
}

export function destruirLepaTaller() {
    clearInterval(timerClima);
    timerClima = null;
    if (ui?.root) {
        ui.root.remove();
    }
    ui = null;
    datosActuales = null;
}
// #endregion
