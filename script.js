// #region 1. IMPORTACIONES Y CONFIGURACIÓN FIREBASE
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-app.js";
import { getDatabase, ref, onValue, update, set } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-database.js";
import { getFirestore, collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-firestore.js";
import { iniciarLepaTaller, actualizarLepaTaller, destruirLepaTaller } from "./lepa_taller.js";
import { iniciarModuloJuegos, detenerJuego, destruirModuloJuegos } from "./juegos_lepa.js";
import { iniciarMensajeriaLepa, detenerMensajeriaLepa, abrirModalMensajeLepa, abrirBandejaMensajesLepa, abrirGuiaFasePrueba } from "./mensajeria_lepa.js";

const firebaseConfig = {
    apiKey: "AIzaSyA-x8ZZvJXAOK7Q18PVWPybmfPZ7xDBNHo",
    authDomain: "tablero-pruebas.firebaseapp.com",
    databaseURL: "https://tablero-pruebas-default-rtdb.firebaseio.com",
    projectId: "tablero-pruebas"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const dbFirestore = getFirestore(app);
// #endregion

// #region 2. CONFIGURACIÓN CENTRALIZADA Y ESTADO
const SESSION_KEY = "hyundai_taller_sesion_v1";
const CACHE_KEY = "hyundai_cache_taller_v1";
const PIN_SUPER_ADMIN = "2099";

const FMT_MXN = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const USUARIOS = {
    jefe:   { nombre: "Jefe de Taller", pin: "0520", esJefe: true },
    daniel: { nombre: "Daniel",         pin: "1234", esJefe: false },
    jorge:  { nombre: "Jorge",          pin: "0000", esJefe: false },
    luis:   { nombre: "Luis",           pin: "5678", esJefe: false }
};

const TECNICOS = Object.entries(USUARIOS)
    .filter(([, u]) => !u.esJefe)
    .map(([id, u]) => ({ id, nombre: u.nombre }));

const CATEGORIAS = [
    { value: "Mantenimiento",               label: "Mantenimiento" },
    { value: "Diagnostico",                 label: "Diagnóstico" },
    { value: "Reparacion",                  label: "Reparación" },
    { value: "Mantenimiento y Diagnostico", label: "Mantenimiento y Diagnóstico" },
    { value: "Mantenimiento y Reparacion",  label: "Mantenimiento y Reparación" },
    { value: "Diagnostico y Reparacion",    label: "Diagnóstico y Reparación" }
];

const DEFAULT_ADICIONALES = ["Kit de Afinación", "Balatas Delanteras", "Balatas Traseras"];

const TITULOS_VISTA = {
    todo:      "Centro de Servicio · Taller",
    recepcion: "Recepción · Autos en espera",
    bahias:    "Bahías · Trabajando",
    kpi:       "KPI · Trabajos terminados",
    destajo:   "Mi Pago Semanal",
    juegos:    "Juegos con Lepa"
};

const state = {
    userRole: null,
    isSuperAdmin: false,
    vistaActual: "todo",
    filtroEspera: "todos",
    filtroBahiaEstado: "todos",
    filtroBahiaTecnico: "",
    kpiSearch: "",
    kpiTechFilter: "",
    // Estado Destajo Semanal
    destajoSemanaId: "",
    destajoTechFilter: "",
    // Datos en vivo
    listaAdicionales: [...DEFAULT_ADICIONALES],
    datosCitas: {},
    datosKpiTaller: {},
    datosHistorialPrepiking: {},
    datosOrdenesFact: {},
    ultimaActOrdenes: "",
    costosMoMap: new Map(),
    sabanaTieneDatos: false,
    // Contadores del tablero en vivo (para Lepa)
    liveCounts: { espera: 0, devueltos: 0, porAceptar: 0, trabajando: 0, terminados: 0 },
    // Control UI
    asignandoKey: null,
    unsubs: [],
    relojTimer: null,
    toastTimer: null,
    lepaTimer: null
};
// #endregion

// #region 3. UTILIDADES (SEGURIDAD, FECHAS, CORTES VIERNES-JUEVES, TOAST Y CONFIRMACIÓN)
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function puedeGestionar() {
    return state.userRole === "jefe" || state.isSuperAdmin;
}

function nombreTecnico(id) {
    if (!id) return "Sin asignar";
    const key = String(id).trim().toLowerCase();
    return USUARIOS[key]?.nombre || String(id).toUpperCase();
}

function horaActualTexto() {
    return new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatearDuracion(msInicio, msFin) {
    if (!msInicio || !msFin || msFin < msInicio) return "";
    const mins = Math.max(1, Math.round((msFin - msInicio) / 60000));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

function extraerAdicionales(cita) {
    const tags = [];
    if (cita?.adicionales) {
        if (Array.isArray(cita.adicionales.lista) && cita.adicionales.lista.length > 0) {
            tags.push(...cita.adicionales.lista.filter(Boolean));
        }
        if (cita.adicionales.diagnostico_adicional && String(cita.adicionales.diagnostico_adicional).trim()) {
            tags.push(`Diag: ${String(cita.adicionales.diagnostico_adicional).trim()}`);
        }
    }
    return tags;
}

function normVin(v) {
    const limpio = String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
    return limpio.length >= 8 ? limpio : "";
}

function normPlaca(p) {
    const limpio = String(p || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
    if (limpio.length < 5 || limpio === "SINPLACAS" || limpio === "PENDIENTE") return "";
    return limpio;
}

function normOrden(o) {
    return String(o || "").trim().toUpperCase();
}

function normFactura(f) {
    const raw = String(f || "").trim().toUpperCase();
    if (!raw || raw === "NAN") return "";
    const dig = raw.replace(/\D/g, "").replace(/^0+/, "");
    return dig || raw;
}

function esCategoriaMantenimiento(cat) {
    return String(cat || "").toLowerCase().includes("mantenimiento");
}

function parseNumeroSeguro(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (val === null || val === undefined) return 0;
    const n = parseFloat(String(val).replace(/[^0-9.-]+/g, ""));
    return Number.isFinite(n) ? n : 0;
}

function parseFechaLocal(val) {
    if (!val && val !== 0) return null;
    if (val instanceof Date) {
        return Number.isNaN(val.getTime()) ? null : new Date(val.getFullYear(), val.getMonth(), val.getDate());
    }
    if (typeof val === "number") {
        if (val > 100000000000) {
            const d = new Date(val);
            return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
        }
        const utc = new Date(Math.round((val - 25569) * 86400 * 1000));
        return Number.isNaN(utc.getTime()) ? null : new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
    }
    const str = String(val).trim();
    if (!str) return null;
    if (/^\d{12,13}$/.test(str)) {
        const d = new Date(Number(str));
        return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        const [y, m, d] = str.slice(0, 10).split("-").map(Number);
        return new Date(y, m - 1, d);
    }
    const p = str.split("/");
    if (p.length === 3) {
        const d = parseInt(p[0], 10);
        const m = parseInt(p[1], 10);
        let y = parseInt(p[2], 10);
        if (y < 100) y += 2000;
        if (!Number.isNaN(d) && !Number.isNaN(m) && !Number.isNaN(y)) return new Date(y, m - 1, d);
    }
    const fb = new Date(str);
    return Number.isNaN(fb.getTime()) ? null : new Date(fb.getFullYear(), fb.getMonth(), fb.getDate());
}

function fechaAISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fechaADMY(d) {
    if (!d || Number.isNaN(d.getTime())) return "-";
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function fechaCortaEs(d) {
    if (!d || Number.isNaN(d.getTime())) return "-";
    return `${String(d.getDate()).padStart(2, "0")} ${MESES_CORTOS[d.getMonth()]}`;
}

function sumarDias(d, dias) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias);
}

/**
 * Calcula el corte semanal de destajo (Viernes a Jueves)
 * con pago el sábado de la semana siguiente (+9 días desde el jueves de cierre).
 * Ejemplo: Vie 11 dic – Jue 17 dic -> Pago: Sáb 26 dic.
 */
function obtenerCorteSemanal(fechaRef = new Date()) {
    const base = new Date(fechaRef.getFullYear(), fechaRef.getMonth(), fechaRef.getDate());
    const diasDesdeViernes = (base.getDay() + 2) % 7;
    const inicio = sumarDias(base, -diasDesdeViernes);
    const fin = sumarDias(inicio, 6);
    const pago = sumarDias(fin, 9);

    const hoy = new Date();
    const hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

    let estado = "en_curso";
    let estadoTexto = "Corte en curso";
    if (hoyMid > fin && hoyMid < pago) {
        estado = "por_pagar";
        estadoTexto = "Cerrado · Próximo pago";
    } else if (hoyMid >= pago) {
        estado = "pagado";
        estadoTexto = "Cerrado / Pagado";
    }

    const id = fechaAISO(inicio);
    const etiquetaCorta = `Vie ${fechaCortaEs(inicio)} – Jue ${fechaCortaEs(fin)}`;
    const pagoTexto = `Sáb ${fechaCortaEs(pago)} ${pago.getFullYear()}`;

    return {
        id,
        inicio,
        fin,
        pago,
        inicioMs: inicio.getTime(),
        finMs: fin.getTime(),
        etiquetaCorta,
        pagoTexto,
        estado,
        estadoTexto
    };
}

function mostrarToast(mensaje, tipo = "") {
    const toast = document.getElementById("tallerToast");
    toast.textContent = mensaje;
    toast.className = `taller-toast visible${tipo ? " " + tipo : ""}`;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
        toast.classList.remove("visible");
    }, 3000);
}

let confirmResolver = null;
const ICONOS_CONFIRM = {
    danger: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="18" height="18"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    ok:     `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" width="18" height="18"><polyline points="20 6 9 17 4 12"/></svg>`,
    warn:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="18" height="18"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`
};

function pedirConfirmacion({ titulo, mensaje, textoOk = "Confirmar", variante = "danger" }) {
    return new Promise((resolve) => {
        confirmResolver = resolve;
        const modal = document.getElementById("modalConfirm");
        const icon = document.getElementById("confirmIcon");
        const btnOk = document.getElementById("btnConfirmOk");

        document.getElementById("confirmTitulo").textContent = titulo;
        document.getElementById("confirmMensaje").textContent = mensaje;
        btnOk.textContent = textoOk;
        btnOk.className = `confirm-btn-ok ${variante}`;
        icon.className = `confirm-icon ${variante}`;
        icon.innerHTML = ICONOS_CONFIRM[variante] || ICONOS_CONFIRM.danger;

        modal.classList.add("abierto");
        btnOk.focus();
    });
}

function cerrarConfirmacion(resultado) {
    const modal = document.getElementById("modalConfirm");
    modal.classList.remove("abierto");
    if (confirmResolver) {
        const res = confirmResolver;
        confirmResolver = null;
        res(resultado);
    }
}
// #endregion

// #region 4. INICIALIZACIÓN DE SELECTORES Y CONTROLES ESTÁTICOS
function poblarSelectores() {
    const loginUser = document.getElementById("loginUser");
    loginUser.innerHTML = Object.entries(USUARIOS)
        .map(([id, u]) => `<option value="${id}">${u.esJefe ? u.nombre : `Técnico · ${u.nombre}`}</option>`)
        .join("");

    const asigCategoria = document.getElementById("asigCategoria");
    asigCategoria.innerHTML = `<option value="">Selecciona categoría...</option>` +
        CATEGORIAS.map(c => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.label)}</option>`).join("");

    const opcionesTecnicos = TECNICOS
        .map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.nombre)}</option>`)
        .join("");

    document.getElementById("asigTecnico").innerHTML = `<option value="">Selecciona técnico...</option>${opcionesTecnicos}`;
    document.getElementById("filtroBahiasTecnico").innerHTML = `<option value="">Todos los técnicos</option>${opcionesTecnicos}`;
    document.getElementById("kpiTechFilter").innerHTML = `<option value="">Todos los técnicos</option>${opcionesTecnicos}`;
    document.getElementById("destajoTechFilter").innerHTML = `<option value="">Todos los técnicos</option>${opcionesTecnicos}`;
}

function actualizarReloj() {
    const now = new Date();
    const fecha = now.toLocaleDateString("es-MX", { weekday: "short", day: "2-digit", month: "short" });
    const hora = now.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
    document.getElementById("relojEnVivo").textContent = `${fecha} · ${hora}`;
}
// #endregion

// #region 5. SESIÓN, LOGIN Y SUSCRIPCIONES FIREBASE (RTDB + FIRESTORE)
function iniciarSesion(user, isAdmin) {
    state.userRole = user;
    state.isSuperAdmin = Boolean(isAdmin);

    try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({
            userRole: state.userRole,
            isSuperAdmin: state.isSuperAdmin
        }));
    } catch { /* sin storage disponible */ }

    document.getElementById("loginOverlay").classList.add("oculto");
    document.getElementById("appShell").classList.remove("oculto");

    const perfil = USUARIOS[user];
    let etiqueta = perfil?.esJefe ? "JEFE DE TALLER" : `TÉCNICO · ${(perfil?.nombre || user).toUpperCase()}`;
    if (state.isSuperAdmin) etiqueta += " · ADMIN";
    document.getElementById("displayUser").textContent = etiqueta;

    const gestion = puedeGestionar();
    document.getElementById("dockBtnRecepcion").classList.toggle("oculto", !gestion);
    document.getElementById("barBtnRecepcion").classList.toggle("oculto", !gestion);
    document.getElementById("kpiWrapEspera").classList.toggle("oculto", !gestion);
    document.getElementById("filtroBahiasTecnico").classList.toggle("oculto", !gestion);
    document.getElementById("kpiTechFilter").classList.toggle("oculto", !gestion);
    document.getElementById("destajoTechFilter").classList.toggle("oculto", !gestion);

    document.getElementById("destajoTitulo").textContent = gestion
        ? "Pago Semanal Estimado · Equipo"
        : `Mi Pago Semanal · ${perfil?.nombre || user}`;

    document.getElementById("btnAdminAdicionalesDock").classList.toggle("oculto", !state.isSuperAdmin);
    document.getElementById("btnAdminAdicionalesBar").classList.toggle("oculto", !state.isSuperAdmin);
    document.getElementById("adminSepBar").classList.toggle("oculto", !state.isSuperAdmin);

    // Iniciar corte semanal seleccionado en la semana actual
    state.destajoSemanaId = obtenerCorteSemanal(new Date()).id;

    actualizarReloj();
    clearInterval(state.relojTimer);
    state.relojTimer = setInterval(actualizarReloj, 15000);

    cambiarVista("todo");
    conectarFirebase();
    iniciarModuloJuegos({
        db,
        userId: state.userRole,
        userName: perfil?.nombre || user,
        onToast: mostrarToast
    });
    iniciarMensajeriaLepa({
        db,
        userRole: state.userRole,
        userName: perfil?.nombre || user,
        esJefeTaller: gestion,
        onToast: mostrarToast
    });

    // Diferir arranque de Lepa para no afectar primer pintado
    clearTimeout(state.lepaTimer);
    state.lepaTimer = setTimeout(() => {
        if (!state.userRole) return;
        iniciarLepaTaller({
            rol: state.userRole,
            nombre: perfil?.nombre || user,
            esJefe: gestion,
            onNavegar: (vista) => cambiarVista(vista),
            onAbrirMensajes: () => abrirBandejaMensajesLepa(),
            onAbrirGuia: () => abrirGuiaFasePrueba(true)
        });
        sincronizarLepa();
    }, 900);
}

function cerrarSesion() {
    state.unsubs.forEach(fn => { try { fn(); } catch { /* noop */ } });
    state.unsubs = [];
    clearInterval(state.relojTimer);
    clearTimeout(state.lepaTimer);
    destruirLepaTaller();
    destruirModuloJuegos();
    detenerMensajeriaLepa();

    state.userRole = null;
    state.isSuperAdmin = false;
    state.datosCitas = {};
    state.datosKpiTaller = {};
    state.datosHistorialPrepiking = {};
    state.datosOrdenesFact = {};
    state.costosMoMap = new Map();
    state.sabanaTieneDatos = false;
    state.filtroEspera = "todos";
    state.filtroBahiaEstado = "todos";
    state.filtroBahiaTecnico = "";
    state.kpiSearch = "";
    state.kpiTechFilter = "";
    state.destajoTechFilter = "";
    state.asignandoKey = null;

    document.getElementById("kpiSearch").value = "";
    document.getElementById("filtroBahiasTecnico").value = "";
    document.getElementById("kpiTechFilter").value = "";
    document.getElementById("destajoTechFilter").value = "";
    document.querySelectorAll("[data-filter-espera]").forEach(b => b.classList.toggle("activo", b.dataset.filterEspera === "todos"));
    document.querySelectorAll("[data-filter-bahia]").forEach(b => b.classList.toggle("activo", b.dataset.filterBahia === "todos"));
    document.getElementById("configPanel").classList.add("oculto");
    document.querySelectorAll(".fondo-modal").forEach(m => m.classList.remove("abierto"));

    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ }

    document.getElementById("appShell").classList.add("oculto");
    document.getElementById("loginOverlay").classList.remove("oculto");
    document.getElementById("loginPin").value = "";
    document.getElementById("loginEstado").textContent = "";
    document.getElementById("loginPin").focus();
}

function agregarCostosDeSnapCrudo(mapa, filas, asesor) {
    if (!Array.isArray(filas)) return;
    const temp = new Map();

    for (const r of filas) {
        if (!r || typeof r !== "object") continue;
        const clas = String(r.CLASIFICACION || r.clasificacion || "").trim().toUpperCase();
        const esMto = clas.includes("MANTENIMIENTO");
        const esRep = clas.includes("MO DE REPARACION") || clas.includes("MO DE REPARACIÓN") ||
            (!esMto && (clas.startsWith("MO DE ") || clas.startsWith("MO ") || clas.includes("MANO DE OBRA")));
        if (!esMto && !esRep) continue;

        const facRaw = String(r["NO.FACTURA"] || r.NO_FACTURA || r.factura || "").trim().toUpperCase();
        const kFac = normFactura(facRaw);
        if (!kFac) continue;

        let costoTot = parseNumeroSeguro(r["COSTO TOTAL"] ?? r.COSTO_TOTAL ?? 0);
        const cantHrs = parseNumeroSeguro(r["CANT./HRS."] ?? r.CANT_HRS ?? 0);
        if (costoTot === 0) {
            const costoUni = parseNumeroSeguro(r["COSTO UNI."] ?? r.COSTO_UNI ?? 0);
            if (costoUni > 0 && cantHrs > 0) costoTot = costoUni * cantHrs;
        }

        if (!temp.has(kFac)) {
            temp.set(kFac, {
                factura: facRaw,
                asesor,
                costo_mto: 0,
                costo_rep: 0,
                costo_total_mo: 0,
                horas_mo: 0,
                tiene_mantenimiento: false,
                descripcion_mto: ""
            });
        }
        const entry = temp.get(kFac);
        if (esMto) {
            entry.costo_mto += costoTot;
            entry.tiene_mantenimiento = true;
            const desc = String(r.DESCRIPCION || r.descripcion || "").trim();
            if (desc && !entry.descripcion_mto) entry.descripcion_mto = desc;
        } else {
            entry.costo_rep += costoTot;
        }
        entry.costo_total_mo = entry.costo_mto + entry.costo_rep;
        entry.horas_mo += cantHrs;
    }

    temp.forEach((val, key) => {
        if (!mapa.has(key)) {
            mapa.set(key, {
                ...val,
                costo_mto: Math.round(val.costo_mto * 100) / 100,
                costo_rep: Math.round(val.costo_rep * 100) / 100,
                costo_total_mo: Math.round(val.costo_total_mo * 100) / 100,
                horas_mo: Math.round(val.horas_mo * 100) / 100
            });
        }
    });
}

function conectarFirebase() {
    state.unsubs.forEach(fn => { try { fn(); } catch { /* noop */ } });
    state.unsubs = [];

    // Pintado instantáneo desde caché local
    try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
            state.datosCitas = JSON.parse(cached) || {};
            renderizarTaller();
        }
    } catch { /* sin caché previa */ }

    // 1. Indicador de conexión RTDB
    const unsubConn = onValue(ref(db, ".info/connected"), (snap) => {
        const conectado = Boolean(snap.val());
        const dot = document.getElementById("syncDot");
        dot.classList.toggle("offline", !conectado);
        dot.title = conectado ? "Conectado en tiempo real" : "Sin conexión a Firebase";
    });

    // 2. Catálogo dinámico de adicionales
    const unsubAdi = onValue(ref(db, "config_taller/adicionales"), (snap) => {
        const val = snap.val();
        state.listaAdicionales = Array.isArray(val) && val.length > 0 ? val : [...DEFAULT_ADICIONALES];
        renderizarListaAdicionalesAdmin();
        if (state.asignandoKey) sincronizarChipsModalAsignar();
    }, (err) => console.error("Error leyendo adicionales:", err));

    // 3. Citas diarias (tablero en vivo)
    const unsubCitas = onValue(ref(db, "citas_diarias"), (snap) => {
        state.datosCitas = snap.val() || {};
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.datosCitas)); } catch { /* cuota llena */ }
        renderizarTaller();
        renderizarDestajo();
    }, (err) => {
        console.error("Error leyendo citas_diarias:", err);
        mostrarToast("Error al sincronizar el tablero con Firebase.", "error");
    });

    // 4. Histórico permanente de trabajos de taller (kpi_taller)
    const unsubKpiTaller = onValue(ref(db, "kpi_taller"), (snap) => {
        state.datosKpiTaller = snap.val() || {};
        renderizarDestajo();
    }, (err) => console.error("Error leyendo kpi_taller:", err));

    // 5. Puente auxiliar Prepiking -> OrdenReparacion / VIN
    const unsubHistorial = onValue(ref(db, "historial_completado"), (snap) => {
        state.datosHistorialPrepiking = snap.val() || {};
        renderizarDestajo();
    }, (err) => console.error("Error leyendo historial_completado:", err));

    // 6. Órdenes Facturadas (publicadas desde main)
    const unsubOrdenes = onValue(ref(db, "ordenes_facturadas_detalle"), (snap) => {
        state.datosOrdenesFact = snap.val() || {};
        let maxTs = 0;
        let ultStr = "";
        Object.values(state.datosOrdenesFact).forEach(mesObj => {
            if (mesObj && Number(mesObj.ts || 0) > maxTs) {
                maxTs = Number(mesObj.ts || 0);
                ultStr = mesObj.ultima_act || "";
            }
        });
        state.ultimaActOrdenes = ultStr;
        renderizarDestajo();
    }, (err) => console.error("Error leyendo ordenes_facturadas_detalle:", err));

    // 7. Sábana de Asesores en Firestore (costos MO acumulados + respaldo snap_crudo)
    const unsubSabana = onSnapshot(collection(dbFirestore, "comisiones_app"), (snapshot) => {
        const mapa = new Map();
        const snaps = [];
        let costosAcum = null;

        snapshot.forEach(docSnap => {
            const d = docSnap.data()?.datos;
            if (docSnap.id === "costos_mo_facturas" && d && typeof d === "object") {
                costosAcum = d;
            } else if (docSnap.id.startsWith("snap_crudo_") && Array.isArray(d)) {
                snaps.push({ asesor: docSnap.id.replace("snap_crudo_", ""), filas: d });
            }
        });

        // Prioridad 1: acumulado histórico guardado por sabana_asesores/app.py
        if (costosAcum) {
            Object.entries(costosAcum).forEach(([k, val]) => {
                if (!val || typeof val !== "object") return;
                const kFac = normFactura(val.factura || k);
                if (!kFac) return;
                const mto = parseNumeroSeguro(val.costo_mto);
                const rep = parseNumeroSeguro(val.costo_rep);
                const tot = parseNumeroSeguro(val.costo_total_mo) || (mto + rep);
                mapa.set(kFac, {
                    factura: String(val.factura || k).toUpperCase(),
                    asesor: val.asesor || "",
                    costo_mto: mto,
                    costo_rep: rep,
                    costo_total_mo: tot,
                    horas_mo: parseNumeroSeguro(val.horas_mo),
                    tiene_mantenimiento: Boolean(val.tiene_mantenimiento || mto > 0),
                    descripcion_mto: val.descripcion_mto || ""
                });
            });
        }

        // Prioridad 2 (respaldo inmediato): snapshots crudos actuales
        snaps.forEach(({ asesor, filas }) => agregarCostosDeSnapCrudo(mapa, filas, asesor));

        state.costosMoMap = mapa;
        state.sabanaTieneDatos = mapa.size > 0;
        renderizarDestajo();
    }, (err) => console.error("Error leyendo Firestore comisiones_app:", err));

    state.unsubs.push(unsubConn, unsubAdi, unsubCitas, unsubKpiTaller, unsubHistorial, unsubOrdenes, unsubSabana);
}
// #endregion

// #region 6. NAVEGACIÓN DE VISTAS Y ZOOM
function cambiarVista(vista) {
    if (vista === "recepcion" && !puedeGestionar()) {
        vista = "todo";
    }
    state.vistaActual = vista;

    document.querySelectorAll("[data-view]").forEach(btn => {
        btn.classList.toggle("activa", btn.dataset.view === vista);
    });

    document.getElementById("tituloVista").textContent = TITULOS_VISTA[vista] || TITULOS_VISTA.todo;

    const gestion = puedeGestionar();
    const verTodo = vista === "todo";

    document.getElementById("zonaJefe").classList.toggle("oculto", !(gestion && (verTodo || vista === "recepcion")));
    document.getElementById("zonaBahias").classList.toggle("oculto", !(verTodo || vista === "bahias"));
    document.getElementById("zonaTerminados").classList.toggle("oculto", !(verTodo || vista === "kpi"));
    document.getElementById("zonaDestajo").classList.toggle("oculto", vista !== "destajo");
    document.getElementById("zonaJuegos").classList.toggle("oculto", vista !== "juegos");

    if (vista !== "juegos") {
        detenerJuego();
    }
    if (vista === "destajo") {
        renderizarDestajo();
    }
}

function inicializarZoom() {
    let currentZoom = parseFloat(localStorage.getItem("tableFontSizeGlobal")) || 0.82;
    const applyZoom = () => {
        document.documentElement.style.setProperty("--table-font-size", currentZoom.toFixed(2) + "rem");
        document.getElementById("zoomLevel").textContent = Math.round((currentZoom / 0.82) * 100) + "%";
    };
    applyZoom();

    document.getElementById("btnZoomIn").addEventListener("click", () => {
        if (currentZoom < 1.25) {
            currentZoom += 0.06;
            localStorage.setItem("tableFontSizeGlobal", currentZoom.toFixed(2));
            applyZoom();
        }
    });

    document.getElementById("btnZoomOut").addEventListener("click", () => {
        if (currentZoom > 0.62) {
            currentZoom -= 0.06;
            localStorage.setItem("tableFontSizeGlobal", currentZoom.toFixed(2));
            applyZoom();
        }
    });

    document.getElementById("btnZoomReset").addEventListener("click", () => {
        currentZoom = 0.82;
        localStorage.setItem("tableFontSizeGlobal", "0.82");
        applyZoom();
    });
}
// #endregion

// #region 7. RENDERIZADO DEL TABLERO Y KPI DIARIO
function renderizarTaller() {
    const entries = Object.entries(state.datosCitas || {});
    const gestion = puedeGestionar();

    const esperaList = [];
    const bahiasList = [];
    const terminadosList = [];

    let countDevueltos = 0;
    let countAsignados = 0;
    let countTrabajando = 0;

    for (const [key, cita] of entries) {
        if (!cita || typeof cita !== "object") continue;
        if (cita.asistio !== "Sí" || cita.oculto || cita.estado_taller === "archivado") continue;

        const item = { key, cita };
        const estado = cita.estado_taller || "";
        const tech = String(cita.tecnico || "").trim().toLowerCase();

        if (estado === "terminado") {
            if (gestion || state.userRole === tech) {
                terminadosList.push(item);
            }
            continue;
        }

        if (!tech) {
            if (gestion) {
                esperaList.push(item);
                if (estado === "rechazado") countDevueltos++;
            }
            continue;
        }

        if (gestion || state.userRole === tech) {
            bahiasList.push(item);
            if (estado === "confirmado") countTrabajando++;
            else countAsignados++;
        }
    }

    esperaList.sort((a, b) => {
        const aRech = a.cita.estado_taller === "rechazado" ? 0 : 1;
        const bRech = b.cita.estado_taller === "rechazado" ? 0 : 1;
        if (aRech !== bRech) return aRech - bRech;
        return String(a.cita.Hora || "").localeCompare(String(b.cita.Hora || ""));
    });

    bahiasList.sort((a, b) => {
        const aConf = a.cita.estado_taller === "confirmado" ? 1 : 0;
        const bConf = b.cita.estado_taller === "confirmado" ? 1 : 0;
        if (aConf !== bConf) return aConf - bConf;
        return (b.cita.ts_asignacion || 0) - (a.cita.ts_asignacion || 0);
    });

    terminadosList.sort((a, b) => (b.cita.ts_termino || 0) - (a.cita.ts_termino || 0));

    state.liveCounts = {
        espera: esperaList.length,
        devueltos: countDevueltos,
        porAceptar: countAsignados,
        trabajando: countTrabajando,
        terminados: terminadosList.length
    };

    document.getElementById("kpiEspera").textContent = esperaList.length;
    document.getElementById("kpiAsignados").textContent = countAsignados;
    document.getElementById("kpiTrabajando").textContent = countTrabajando;
    document.getElementById("kpiTerminados").textContent = terminadosList.length;

    const dockBadgeEspera = document.getElementById("dockBadgeEspera");
    dockBadgeEspera.textContent = esperaList.length;
    dockBadgeEspera.classList.toggle("oculto", esperaList.length === 0);

    const dockBadgeBahias = document.getElementById("dockBadgeBahias");
    dockBadgeBahias.textContent = bahiasList.length;
    dockBadgeBahias.classList.toggle("oculto", bahiasList.length === 0);

    if (gestion) {
        renderizarEspera(esperaList);
    }
    renderizarBahias(bahiasList);
    renderizarTerminados(terminadosList);
    sincronizarLepa();
}

function renderizarEspera(lista) {
    const filtrada = state.filtroEspera === "rechazado"
        ? lista.filter(({ cita }) => cita.estado_taller === "rechazado")
        : lista;

    document.getElementById("badgeEspera").textContent = filtrada.length;
    const grid = document.getElementById("grid-espera");

    if (filtrada.length === 0) {
        grid.innerHTML = `
            <div class="empty-state">
                <strong>Sin unidades en espera</strong>
                ${state.filtroEspera === "rechazado"
                    ? "No hay vehículos devueltos por técnicos en este momento."
                    : "Cuando los asesores marquen asistencia, las unidades aparecerán aquí."}
            </div>
        `;
        return;
    }

    grid.innerHTML = filtrada.map(({ key, cita }) => {
        const esRechazado = cita.estado_taller === "rechazado";
        const folio = escapeHtml(cita.Folio || key);
        const placas = escapeHtml(cita.Placas || "S/P");
        const vehiculo = escapeHtml(cita.Vehiculo || "Vehículo sin especificar");
        const cliente = escapeHtml(cita.Cliente || "Sin cliente");
        const asesor = escapeHtml(cita.Asesor || "Sin asesor");
        const fechaHora = escapeHtml(`${cita.Fecha || "-"} · ${cita.Hora || "-"}`);
        const servicio = escapeHtml(cita.Servicio || "Sin descripción");

        return `
            <article class="car-card ${esRechazado ? "estado-rechazado" : "estado-espera"}">
                <div class="car-top">
                    <div>
                        <div class="car-modelo">${vehiculo}</div>
                        <div class="car-sub">Folio ${folio} · ${fechaHora}</div>
                    </div>
                    <span class="placa-pill">${placas}</span>
                </div>

                <div>
                    <span class="status-pill ${esRechazado ? "rechazado" : "espera"}">
                        ${esRechazado ? "Devuelto por técnico" : "En espera de bahía"}
                    </span>
                </div>

                <div class="car-meta-grid">
                    <div>
                        <div class="meta-label">Cliente</div>
                        <div class="meta-val">${cliente}</div>
                    </div>
                    <div>
                        <div class="meta-label">Asesor</div>
                        <div class="meta-val">${asesor}</div>
                    </div>
                    <div class="meta-item-full">
                        <div class="meta-label">Servicio solicitado</div>
                        <div class="meta-val servicio">${servicio}</div>
                    </div>
                </div>

                <div class="car-actions">
                    <button type="button" class="btn-card primary" data-action="abrir-asignar" data-key="${escapeHtml(key)}">
                        Asignar a Bahía
                    </button>
                    <button type="button" class="btn-card" data-action="mensaje" data-key="${escapeHtml(key)}">
                        💬 Mensaje
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

function renderizarBahias(lista) {
    const filtrada = lista.filter(({ cita }) => {
        const estado = cita.estado_taller === "confirmado" ? "confirmado" : "asignado";
        if (state.filtroBahiaEstado !== "todos" && estado !== state.filtroBahiaEstado) return false;
        if (state.filtroBahiaTecnico && String(cita.tecnico || "").trim().toLowerCase() !== state.filtroBahiaTecnico) return false;
        return true;
    });

    document.getElementById("badgeBahias").textContent = filtrada.length;
    const grid = document.getElementById("grid-bahias");

    if (filtrada.length === 0) {
        grid.innerHTML = `
            <div class="empty-state">
                <strong>No hay unidades en bahía</strong>
                ${lista.length > 0
                    ? "Ajusta los filtros de estado o técnico para ver otras unidades."
                    : "Las unidades asignadas aparecerán aquí automáticamente."}
            </div>
        `;
        return;
    }

    const gestion = puedeGestionar();

    grid.innerHTML = filtrada.map(({ key, cita }) => {
        const isConfirmado = cita.estado_taller === "confirmado";
        const techId = String(cita.tecnico || "").trim().toLowerCase();
        const esMiUnidad = state.userRole === techId;

        const folio = escapeHtml(cita.Folio || key);
        const placas = escapeHtml(cita.Placas || "S/P");
        const vehiculo = escapeHtml(cita.Vehiculo || "Vehículo sin especificar");
        const cliente = escapeHtml(cita.Cliente || "Sin cliente");
        const asesor = escapeHtml(cita.Asesor || "Sin asesor");
        const servicio = escapeHtml(cita.Servicio || "Sin descripción");
        const categoria = escapeHtml(cita.categoria || "Sin categoría");
        const notas = escapeHtml(cita.lineas_extra || "");
        const adicionales = extraerAdicionales(cita);
        const tiempoRef = isConfirmado
            ? `Inicio: ${escapeHtml(cita.hora_confirmacion || cita.hora_asignacion || "-")}`
            : `Asig: ${escapeHtml(cita.hora_asignacion || "-")}`;

        let accionesHTML = "";
        if (esMiUnidad) {
            if (!isConfirmado) {
                accionesHTML += `
                    <button type="button" class="btn-card ok" data-action="confirmar" data-key="${escapeHtml(key)}">Aceptar</button>
                    <button type="button" class="btn-card danger" data-action="rechazar" data-key="${escapeHtml(key)}">Devolver</button>
                `;
            } else {
                accionesHTML += `
                    <button type="button" class="btn-card ok" data-action="terminar" data-key="${escapeHtml(key)}">Terminar Trabajo</button>
                `;
            }
            accionesHTML += `
                <button type="button" class="btn-card" data-action="mensaje" data-key="${escapeHtml(key)}">💬 Mensaje al Asesor</button>
            `;
        }
        if (gestion) {
            accionesHTML += `
                <button type="button" class="btn-card" data-action="mensaje" data-key="${escapeHtml(key)}">💬 Mensaje</button>
                <button type="button" class="btn-card warn" data-action="desasignar" data-key="${escapeHtml(key)}">Desasignar</button>
            `;
        }

        const tagsHTML = adicionales.length > 0
            ? `<div class="adicional-tags">${adicionales.map(t => `<span class="adicional-tag">${escapeHtml(t)}</span>`).join("")}</div>`
            : `<span>Ninguno</span>`;

        return `
            <article class="car-card ${isConfirmado ? "estado-confirmado" : "estado-asignado"}">
                <div class="car-top">
                    <div>
                        <div class="car-modelo">${vehiculo}</div>
                        <div class="car-sub">Folio ${folio} · ${tiempoRef}</div>
                    </div>
                    <span class="placa-pill">${placas}</span>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                    <span class="status-pill ${isConfirmado ? "confirmado" : "asignado"}">
                        ${isConfirmado ? "Trabajando" : "Por aceptar"} · ${escapeHtml(nombreTecnico(techId))}
                    </span>
                </div>

                <div class="car-meta-grid">
                    <div>
                        <div class="meta-label">Cliente</div>
                        <div class="meta-val">${cliente}</div>
                    </div>
                    <div>
                        <div class="meta-label">Asesor</div>
                        <div class="meta-val">${asesor}</div>
                    </div>
                    <div class="meta-item-full">
                        <div class="meta-label">Servicio</div>
                        <div class="meta-val servicio">${servicio}</div>
                    </div>
                </div>

                <div class="car-trabajo-resumen">
                    <div class="car-trabajo-row">
                        <span class="car-trabajo-lbl">Categoría:</span>
                        <strong class="txt-ok">${categoria}</strong>
                    </div>
                    <div class="car-trabajo-row">
                        <span class="car-trabajo-lbl">Adicionales:</span>
                        ${tagsHTML}
                    </div>
                    ${notas ? `
                        <div class="car-trabajo-row">
                            <span class="car-trabajo-lbl">Notas:</span>
                            <span>${notas}</span>
                        </div>
                    ` : ""}
                </div>

                ${accionesHTML ? `<div class="car-actions">${accionesHTML}</div>` : ""}
            </article>
        `;
    }).join("");
}

function renderizarTerminados(lista) {
    const query = state.kpiSearch.trim().toLowerCase();
    const techFilter = state.kpiTechFilter;

    const filtrada = lista.filter(({ key, cita }) => {
        const tech = String(cita.tecnico || "").trim().toLowerCase();
        if (techFilter && tech !== techFilter) return false;
        if (!query) return true;

        const adicTxt = extraerAdicionales(cita).join(" ");
        const haystack = [
            cita.Folio || key,
            cita.Placas,
            cita.Vehiculo,
            cita.Cliente,
            cita.categoria,
            adicTxt,
            nombreTecnico(tech),
            tech
        ].join(" ").toLowerCase();

        return haystack.includes(query);
    });

    document.getElementById("badgeTerminados").textContent = filtrada.length;
    const tbody = document.getElementById("tbody-terminados");

    if (filtrada.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align:center; color:var(--texto-secundario); padding:24px;">
                    ${lista.length > 0 ? "No hay coincidencias con la búsqueda actual." : "Aún no hay trabajos terminados registrados."}
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = filtrada.map(({ key, cita }) => {
        const folio = escapeHtml(cita.Folio || key);
        const placas = escapeHtml(cita.Placas || "S/P");
        const vehiculo = escapeHtml(cita.Vehiculo || "-");
        const cliente = escapeHtml(cita.Cliente || "");
        const categoria = escapeHtml(cita.categoria || "-");
        const adicionales = extraerAdicionales(cita);
        const adicTxt = adicionales.length > 0 ? escapeHtml(adicionales.join(" | ")) : "Ninguno";
        const tech = escapeHtml(nombreTecnico(cita.tecnico));
        const duracion = formatearDuracion(cita.ts_confirmacion || cita.ts_asignacion, cita.ts_termino);

        const acciones = state.isSuperAdmin
            ? `
                <div class="kpi-actions-cell">
                    <button type="button" class="btn-mini" data-action="revertir" data-key="${escapeHtml(key)}">Revertir</button>
                    <button type="button" class="btn-mini danger" data-action="archivar" data-key="${escapeHtml(key)}">Ocultar</button>
                </div>
            `
            : `<span class="status-pill terminado">Terminado</span>`;

        return `
            <tr>
                <td style="color:var(--texto-secundario); font-weight:600;">${folio}</td>
                <td><span class="placa-pill">${placas}</span></td>
                <td>
                    <strong>${vehiculo}</strong>
                    <span class="kpi-sub-txt">${cliente}</span>
                </td>
                <td><strong class="txt-ok">${categoria}</strong></td>
                <td>${adicTxt}</td>
                <td><strong>${tech}</strong></td>
                <td>
                    <span class="kpi-sub-txt">Asig: ${escapeHtml(cita.hora_asignacion || "-")}</span>
                    <span class="kpi-sub-txt">Fin: ${escapeHtml(cita.hora_termino || "-")}</span>
                    ${duracion ? `<span class="kpi-duracion">${escapeHtml(duracion)}</span>` : ""}
                </td>
                <td>${acciones}</td>
            </tr>
        `;
    }).join("");
}
// #endregion

// #region 7.5 MOTOR DE DESTAJO SEMANAL (CONCILIACIÓN KPI_TALLER + ÓRDENES FACTURADAS + SÁBANA MO)
function construirDatasetDestajo() {
    // 1. Índice auxiliar de historial_completado (Prepiking) por Folio para rescatar VIN / OrdenReparacion
    const histPorFolio = new Map();
    Object.values(state.datosHistorialPrepiking || {}).forEach(h => {
        if (!h || !h.Folio) return;
        histPorFolio.set(String(h.Folio).trim(), h);
    });

    // 2. Índice de Órdenes Facturadas (todos los meses cargados en main)
    const ordPorOrden = new Map();
    const ordPorVin = new Map();
    const ordPorPlaca = new Map();

    Object.values(state.datosOrdenesFact || {}).forEach(mesObj => {
        if (!mesObj || !mesObj.ordenes) return;
        Object.values(mesObj.ordenes).forEach(ord => {
            if (!ord || !ord.orden) return;
            const dFac = parseFechaLocal(ord.fecha);
            const item = { ...ord, _fechaDate: dFac };

            const kOrd = normOrden(ord.orden);
            if (kOrd) ordPorOrden.set(kOrd, item);

            const kVin = normVin(ord.vin);
            if (kVin) {
                if (!ordPorVin.has(kVin)) ordPorVin.set(kVin, []);
                ordPorVin.get(kVin).push(item);
            }

            const kPl = normPlaca(ord.placas);
            if (kPl) {
                if (!ordPorPlaca.has(kPl)) ordPorPlaca.set(kPl, []);
                ordPorPlaca.get(kPl).push(item);
            }
        });
    });

    const buscarMejorOrden = (candidatos, fechaFinDate) => {
        if (!Array.isArray(candidatos) || candidatos.length === 0) return null;
        if (!fechaFinDate) return candidatos[candidatos.length - 1];

        const finMs = fechaFinDate.getTime();
        let mejor = null;
        let mejorDiff = Infinity;

        for (const ord of candidatos) {
            if (!ord._fechaDate) continue;
            const diffDias = (ord._fechaDate.getTime() - finMs) / 86400000;
            // Permitir desde 3 días antes (si se pre-facturó o cerró con desfase) hasta 45 días después
            if (diffDias >= -3 && diffDias <= 45) {
                const absDiff = Math.abs(diffDias);
                if (absDiff < mejorDiff) {
                    mejorDiff = absDiff;
                    mejor = ord;
                }
            }
        }
        return mejor;
    };

    // 3. Recolectar y deduplicar trabajos terminados de kpi_taller (+ terminados del día en citas_diarias)
    const trabajosPorClave = new Map();

    const registrarTrabajo = (rawKey, t, tsFallback) => {
        if (!t || typeof t !== "object") return;
        const tech = String(t.tecnico || "").trim().toLowerCase();
        if (!tech) return;

        const folio = String(t.Folio || String(rawKey).split("_")[0] || "").trim();
        let ts = Number(t.ts_termino || 0);
        if (!ts) {
            const parts = String(rawKey).split("_");
            if (parts.length >= 2) ts = parseInt(parts[parts.length - 1], 10) || 0;
        }
        if (!ts) ts = tsFallback || 0;

        const fechaFinDate = (ts > 100000000000 ? parseFechaLocal(ts) : null) || parseFechaLocal(t.Fecha);
        const dedupKey = folio ? `${folio}_${tech}` : `${rawKey}_${tech}`;

        const existente = trabajosPorClave.get(dedupKey);
        if (existente && existente.ts >= ts) return;

        const citaLive = folio ? state.datosCitas[folio] : null;
        const hist = folio ? histPorFolio.get(folio) : null;

        const vin = normVin(t.VIN || hist?.VIN || citaLive?.VIN);
        const placas = String(t.Placas || hist?.Placas || citaLive?.Placas || "").trim().toUpperCase();
        const placaNorm = normPlaca(placas);
        const ordenRep = normOrden(t.OrdenReparacion || hist?.OrdenReparacion || "");

        trabajosPorClave.set(dedupKey, {
            folio: folio || rawKey,
            tech,
            categoria: t.categoria || "",
            esMant: esCategoriaMantenimiento(t.categoria),
            vehiculo: t.Vehiculo || hist?.Vehiculo || citaLive?.Vehiculo || "-",
            cliente: t.Cliente || hist?.Cliente || citaLive?.Cliente || "",
            asesor: t.Asesor || hist?.Asesor || citaLive?.Asesor || "-",
            servicio: t.Servicio || hist?.Servicio || citaLive?.Servicio || "",
            adicionales: extraerAdicionales(t),
            vin,
            placas: placas || "S/P",
            placaNorm,
            ordenRep,
            ts,
            fechaFinDate
        });
    };

    Object.entries(state.datosKpiTaller || {}).forEach(([k, t]) => registrarTrabajo(k, t, 0));

    // Incluir trabajos marcados como terminados en citas_diarias por si alguno aún no estaba en kpi_taller
    Object.entries(state.datosCitas || {}).forEach(([k, c]) => {
        if (c && c.estado_taller === "terminado" && c.tecnico) {
            registrarTrabajo(k, c, Date.now());
        }
    });

    // 4. Conciliar cada trabajo con Órdenes Facturadas y Costos MO de Sábana
    const conciliados = [];
    for (const trab of trabajosPorClave.values()) {
        let ordMatch = null;
        if (trab.ordenRep && ordPorOrden.has(trab.ordenRep)) {
            ordMatch = ordPorOrden.get(trab.ordenRep);
        }
        if (!ordMatch && trab.vin && ordPorVin.has(trab.vin)) {
            ordMatch = buscarMejorOrden(ordPorVin.get(trab.vin), trab.fechaFinDate);
        }
        if (!ordMatch && trab.placaNorm && ordPorPlaca.has(trab.placaNorm)) {
            ordMatch = buscarMejorOrden(ordPorPlaca.get(trab.placaNorm), trab.fechaFinDate);
        }

        const facturado = Boolean(ordMatch);
        const fechaFactDate = ordMatch?._fechaDate || null;
        const corteFact = fechaFactDate ? obtenerCorteSemanal(fechaFactDate) : null;
        const corteFin = trab.fechaFinDate ? obtenerCorteSemanal(trab.fechaFinDate) : null;

        let costoMto = 0;
        let costoRep = 0;
        let costoTotal = 0;
        let tieneCostoSabana = false;
        let descSabana = "";

        if (facturado && ordMatch.factura) {
            const kFac = normFactura(ordMatch.factura);
            const sab = kFac ? state.costosMoMap.get(kFac) : null;
            if (sab) {
                costoMto = sab.costo_mto || 0;
                costoRep = sab.costo_rep || 0;
                costoTotal = sab.costo_total_mo || (costoMto + costoRep);
                tieneCostoSabana = true;
                descSabana = sab.descripcion_mto || "";
            }
        }

        conciliados.push({
            ...trab,
            facturado,
            ordenFact: ordMatch?.orden || "",
            factura: ordMatch?.factura || "",
            fechaFactDate,
            corteFactId: corteFact?.id || "",
            corteFinId: corteFin?.id || "",
            costoMto,
            costoRep,
            costoTotal,
            tieneCostoSabana,
            descSabana
        });
    }

    return conciliados;
}

function obtenerCortesDisponibles(conciliados) {
    const mapa = new Map();
    const hoy = new Date();
    // Siempre garantizar la semana actual y las 7 anteriores
    for (let i = 0; i < 8; i++) {
        const c = obtenerCorteSemanal(sumarDias(hoy, -i * 7));
        mapa.set(c.id, c);
    }
    // Agregar cualquier corte más antiguo que tenga registros facturados
    conciliados.forEach(item => {
        if (item.fechaFactDate) {
            const c = obtenerCorteSemanal(item.fechaFactDate);
            if (!mapa.has(c.id)) mapa.set(c.id, c);
        }
    });

    return Array.from(mapa.values()).sort((a, b) => b.inicioMs - a.inicioMs);
}

function resumirCorte(conciliados, corteId, techFilter = "") {
    const items = conciliados.filter(it => {
        if (techFilter && it.tech !== techFilter) return false;
        return it.esMant && it.facturado && it.corteFactId === corteId;
    });

    let monto = 0;
    let montoMto = 0;
    let montoRep = 0;
    let sinSabana = 0;

    items.forEach(it => {
        if (it.tieneCostoSabana) {
            monto += it.costoTotal;
            montoMto += it.costoMto;
            montoRep += it.costoRep;
        } else {
            sinSabana++;
        }
    });

    return {
        facturados: items.length,
        monto,
        montoMto,
        montoRep,
        sinSabana,
        items
    };
}

function sincronizarLepa(conciliadosPre = null) {
    if (!state.userRole) return;
    const conciliados = conciliadosPre || construirDatasetDestajo();
    const gestion = puedeGestionar();
    const techFiltro = gestion ? "" : state.userRole;

    const corteHoy = obtenerCorteSemanal(new Date());
    const cortePrev = obtenerCorteSemanal(sumarDias(corteHoy.inicio, -7));

    const resActual = resumirCorte(conciliados, corteHoy.id, techFiltro);
    const resPrev = resumirCorte(conciliados, cortePrev.id, techFiltro);

    const pendientesFacturar = conciliados.filter(it =>
        it.esMant && !it.facturado && (!techFiltro || it.tech === techFiltro)
    ).length;

    const resumenTecnicos = gestion
        ? TECNICOS.map(t => {
            const r = resumirCorte(conciliados, corteHoy.id, t.id);
            return { id: t.id, nombre: t.nombre, facturados: r.facturados, monto: r.monto };
        }).sort((a, b) => b.monto - a.monto)
        : [];

    actualizarLepaTaller({
        ...state.liveCounts,
        pendientesFacturar,
        corteActual: {
            id: corteHoy.id,
            etiquetaCorta: corteHoy.etiquetaCorta,
            pagoTexto: corteHoy.pagoTexto,
            ...resActual
        },
        corteAnteriorPorPagar: cortePrev.estado === "por_pagar"
            ? {
                id: cortePrev.id,
                etiquetaCorta: cortePrev.etiquetaCorta,
                pagoTexto: cortePrev.pagoTexto,
                ...resPrev
            }
            : null,
        resumenTecnicos
    });
}

function renderizarDestajo() {
    if (!state.userRole) return;
    const conciliados = construirDatasetDestajo();
    sincronizarLepa(conciliados);

    // Si la vista Destajo no está abierta, evitamos pintar las tablas de más (ahorra CPU)
    if (state.vistaActual !== "destajo") return;

    const gestion = puedeGestionar();
    const techFiltro = gestion ? state.destajoTechFilter : state.userRole;

    // 1. Poblar selector de cortes semanales
    const cortes = obtenerCortesDisponibles(conciliados);
    if (!state.destajoSemanaId || !cortes.some(c => c.id === state.destajoSemanaId)) {
        state.destajoSemanaId = cortes[0]?.id || obtenerCorteSemanal(new Date()).id;
    }

    const selSemana = document.getElementById("destajoSemanaSelect");
    selSemana.innerHTML = cortes.map(c => {
        const tag = c.estado === "en_curso" ? "En curso" : (c.estado === "por_pagar" ? "Por pagar" : "Pagado");
        return `<option value="${c.id}" ${c.id === state.destajoSemanaId ? "selected" : ""}>${c.etiquetaCorta} · ${tag}</option>`;
    }).join("");

    const corteSel = cortes.find(c => c.id === state.destajoSemanaId) || obtenerCorteSemanal(new Date());

    // 2. Estado del corte y barra meta
    const badgeEstado = document.getElementById("destajoEstadoCorte");
    badgeEstado.textContent = corteSel.estadoTexto;
    badgeEstado.className = `status-pill ${corteSel.estado === "en_curso" ? "asignado" : (corteSel.estado === "por_pagar" ? "confirmado" : "terminado")}`;

    document.getElementById("destajoPagoInfo").innerHTML =
        `Corte: <strong>${escapeHtml(corteSel.etiquetaCorta)}</strong> · Fecha de pago: <strong class="txt-ok">${escapeHtml(corteSel.pagoTexto)}</strong>`;

    const infoOrd = state.ultimaActOrdenes ? `Órdenes Fact.: ${state.ultimaActOrdenes}` : "Órdenes Fact.: sin cargar";
    const infoSab = state.sabanaTieneDatos ? `Sábana MO: ${state.costosMoMap.size} facturas` : "Sábana MO: pendiente";
    document.getElementById("destajoSyncInfo").textContent = `${infoOrd} · ${infoSab}`;

    // 3. Filtrar ÚNICAMENTE Mantenimientos Facturados del corte seleccionado
    const delUsuario = conciliados.filter(it => !techFiltro || it.tech === techFiltro);
    const mantFacturados = delUsuario
        .filter(it => it.esMant && it.facturado && it.corteFactId === corteSel.id)
        .sort((a, b) => (b.fechaFactDate?.getTime() || 0) - (a.fechaFactDate?.getTime() || 0));

    // 4. KPIs del corte (prácticos y directos)
    let totMo = 0;
    let totMto = 0;
    let totRep = 0;
    let conSabana = 0;
    let sinSabana = 0;

    mantFacturados.forEach(it => {
        if (it.tieneCostoSabana) {
            conSabana++;
            totMo += it.costoTotal;
            totMto += it.costoMto;
            totRep += it.costoRep;
        } else {
            sinSabana++;
        }
    });

    document.getElementById("destajoMontoTotal").textContent = FMT_MXN.format(totMo);
    document.getElementById("destajoMontoSub").textContent = sinSabana > 0
        ? `Pago ${corteSel.pagoTexto} · ${sinSabana} pendiente(s) de Sábana`
        : `Fecha de pago: ${corteSel.pagoTexto}`;
    document.getElementById("destajoMantFact").textContent = mantFacturados.length;
    document.getElementById("destajoDesgloseMo").textContent = `MO Mant: ${FMT_MXN.format(totMto)} · MO Rep: ${FMT_MXN.format(totRep)}`;

    // Mostrar/ocultar columna Técnico (solo visible cuando Jefe/Admin ve "Todos")
    const mostrarColTec = gestion && !techFiltro;
    document.querySelectorAll(".col-destajo-tec").forEach(el => el.classList.toggle("oculto", !mostrarColTec));

    // Tarjetas móviles (celular / tablet)
    const mobileCont = document.getElementById("destajoMobileCards");
    if (mantFacturados.length === 0) {
        mobileCont.innerHTML = `
            <div class="empty-state">
                <strong>Sin mantenimientos facturados en este corte</strong>
                Selecciona otra semana arriba o espera la actualización de facturación.
            </div>
        `;
    } else {
        mobileCont.innerHTML = mantFacturados.map(it => `
            <article class="destajo-m-card">
                <div class="destajo-m-top">
                    <div>
                        <div class="car-modelo">${escapeHtml(it.vehiculo)}</div>
                        <div class="car-sub">${escapeHtml(fechaADMY(it.fechaFactDate))} · ${escapeHtml(it.placas)}</div>
                    </div>
                    <div class="destajo-m-monto">
                        ${it.tieneCostoSabana ? FMT_MXN.format(it.costoTotal) : `<span class="status-pill confirmado">Sin Sábana</span>`}
                    </div>
                </div>
                <div class="destajo-m-meta">
                    <span>Ord: <strong>${escapeHtml(it.ordenFact || "-")}</strong> · Fac: ${escapeHtml(it.factura || "-")}</span>
                    ${mostrarColTec ? `<span>Téc: <strong>${escapeHtml(nombreTecnico(it.tech))}</strong></span>` : ""}
                </div>
                <div class="destajo-m-meta">
                    <span>${escapeHtml(it.descSabana || it.servicio || it.categoria)}</span>
                    ${it.tieneCostoSabana && it.costoRep > 0 ? `<span>Mant: ${FMT_MXN.format(it.costoMto)} + Rep: ${FMT_MXN.format(it.costoRep)}</span>` : ""}
                </div>
            </article>
        `).join("");
    }

    // Tabla escritorio
    const tbodyFact = document.getElementById("tbody-destajo-facturados");
    const colSpanFact = mostrarColTec ? 9 : 8;
    if (mantFacturados.length === 0) {
        tbodyFact.innerHTML = `
            <tr>
                <td colspan="${colSpanFact}" style="text-align:center; color:var(--texto-secundario); padding:24px;">
                    Sin mantenimientos facturados en este corte semanal.
                </td>
            </tr>
        `;
    } else {
        const rowsHtml = mantFacturados.map(it => {
            const celdaCosto = it.tieneCostoSabana
                ? `<td class="num-col">${FMT_MXN.format(it.costoMto)}</td>
                   <td class="num-col">${FMT_MXN.format(it.costoRep)}</td>
                   <td class="num-col money-strong">${FMT_MXN.format(it.costoTotal)}</td>`
                : `<td class="num-col" colspan="3"><span class="status-pill confirmado">Facturado · Sábana pendiente</span></td>`;

            return `
                <tr>
                    <td><strong>${escapeHtml(fechaADMY(it.fechaFactDate))}</strong></td>
                    <td>
                        <strong>${escapeHtml(it.ordenFact || "-")}</strong>
                        <span class="kpi-sub-txt">Fac: ${escapeHtml(it.factura || "-")}</span>
                    </td>
                    <td><span class="placa-pill">${escapeHtml(it.placas)}</span></td>
                    <td>
                        <strong>${escapeHtml(it.vehiculo)}</strong>
                        <span class="kpi-sub-txt">${escapeHtml(it.cliente)}</span>
                    </td>
                    <td>
                        <strong class="txt-ok">${escapeHtml(it.categoria)}</strong>
                        <span class="kpi-sub-txt">${escapeHtml(it.descSabana || it.servicio || "-")}</span>
                    </td>
                    ${mostrarColTec ? `<td><strong>${escapeHtml(nombreTecnico(it.tech))}</strong></td>` : ""}
                    ${celdaCosto}
                </tr>
            `;
        }).join("");

        tbodyFact.innerHTML = rowsHtml + `
            <tr class="row-total-destajo">
                <td colspan="${mostrarColTec ? 6 : 5}">TOTAL ESTIMADO A PAGAR (${mantFacturados.length} unidades)</td>
                <td class="num-col">${FMT_MXN.format(totMto)}</td>
                <td class="num-col">${FMT_MXN.format(totRep)}</td>
                <td class="num-col money-strong">${FMT_MXN.format(totMo)}</td>
            </tr>
        `;
    }
}
// #endregion

// #region 8. MODAL DE ASIGNACIÓN Y GESTIÓN DE ADICIONALES
function abrirModalAsignar(key) {
    const cita = state.datosCitas[key];
    if (!cita) {
        mostrarToast("Esta unidad ya no está disponible.", "error");
        return;
    }

    state.asignandoKey = key;

    document.getElementById("asigResumenVehiculo").textContent =
        `${cita.Vehiculo || "Vehículo"} · Placas ${cita.Placas || "S/P"} · Folio ${cita.Folio || key}`;

    document.getElementById("asigDetalleBox").innerHTML = `
        <div>
            <div class="meta-label">Cliente</div>
            <div class="meta-val">${escapeHtml(cita.Cliente || "-")}</div>
        </div>
        <div>
            <div class="meta-label">Asesor</div>
            <div class="meta-val">${escapeHtml(cita.Asesor || "-")}</div>
        </div>
        <div>
            <div class="meta-label">Cita</div>
            <div class="meta-val">${escapeHtml(`${cita.Fecha || "-"} · ${cita.Hora || "-"}`)}</div>
        </div>
        <div class="meta-item-full">
            <div class="meta-label">Servicio solicitado</div>
            <div class="meta-val servicio">${escapeHtml(cita.Servicio || "Sin descripción")}</div>
        </div>
    `;

    document.getElementById("asigCategoria").value = "";
    document.getElementById("asigTecnico").value = "";
    document.getElementById("asigDiagAdi").value = "";
    document.getElementById("asigNotas").value = "";
    document.getElementById("asigError").textContent = "";

    sincronizarChipsModalAsignar([]);
    document.getElementById("modalAsignar").classList.add("abierto");
    document.getElementById("asigCategoria").focus();
}

function sincronizarChipsModalAsignar(preservar) {
    const cont = document.getElementById("asigAdicionalesGrid");
    const seleccionados = Array.isArray(preservar)
        ? new Set(preservar)
        : new Set(Array.from(cont.querySelectorAll("input:checked")).map(i => i.value));

    if (state.listaAdicionales.length === 0) {
        cont.innerHTML = `<span style="font-size:0.78rem; color:var(--texto-secundario);">Sin adicionales configurados.</span>`;
        return;
    }

    cont.innerHTML = state.listaAdicionales.map(item => {
        const checked = seleccionados.has(item);
        return `
            <label class="chip-check ${checked ? "activo" : ""}">
                <input type="checkbox" value="${escapeHtml(item)}" ${checked ? "checked" : ""}>
                <span>${escapeHtml(item)}</span>
            </label>
        `;
    }).join("");
}

function cerrarModalAsignar() {
    state.asignandoKey = null;
    document.getElementById("modalAsignar").classList.remove("abierto");
}

function renderizarListaAdicionalesAdmin() {
    const cont = document.getElementById("listaAdicionalesAdmin");
    if (!cont) return;

    if (state.listaAdicionales.length === 0) {
        cont.innerHTML = `<div class="empty-state">No hay adicionales registrados.</div>`;
        return;
    }

    cont.innerHTML = state.listaAdicionales.map((item, idx) => `
        <div class="adicional-admin-item">
            <span>${escapeHtml(item)}</span>
            <button type="button" class="btn-mini danger" data-del-adicional="${idx}">Quitar</button>
        </div>
    `).join("");
}

function abrirModalAdicionales() {
    if (!state.isSuperAdmin) return;
    document.getElementById("inputNuevoAdicional").value = "";
    document.getElementById("adicionalError").textContent = "";
    renderizarListaAdicionalesAdmin();
    document.getElementById("modalAdicionales").classList.add("abierto");
    document.getElementById("inputNuevoAdicional").focus();
}
// #endregion

// #region 9. ACCIONES DE ESCRITURA EN FIREBASE
async function guardarAsignacion(e) {
    e.preventDefault();
    const key = state.asignandoKey;
    if (!key) return;

    const categoria = document.getElementById("asigCategoria").value;
    const tecnico = document.getElementById("asigTecnico").value;
    const notas = document.getElementById("asigNotas").value.trim();
    const diagAdi = document.getElementById("asigDiagAdi").value.trim();
    const seleccionados = Array.from(document.querySelectorAll("#asigAdicionalesGrid input:checked"))
        .map(chk => chk.value);

    const errBox = document.getElementById("asigError");
    if (!categoria || !tecnico) {
        errBox.textContent = "Selecciona una categoría de trabajo y un técnico.";
        return;
    }
    errBox.textContent = "";

    const btn = document.getElementById("btnConfirmarAsignar");
    btn.disabled = true;
    btn.textContent = "Asignando...";

    try {
        await update(ref(db, `citas_diarias/${key}`), {
            tecnico,
            categoria,
            lineas_extra: notas,
            estado_taller: "asignado",
            hora_asignacion: horaActualTexto(),
            ts_asignacion: Date.now(),
            adicionales: {
                lista: seleccionados,
                diagnostico_adicional: diagAdi
            }
        });
        cerrarModalAsignar();
        mostrarToast(`Unidad asignada a ${nombreTecnico(tecnico)}.`, "ok");
    } catch (err) {
        console.error("Error asignando unidad:", err);
        errBox.textContent = "No se pudo guardar la asignación. Revisa tu conexión.";
    } finally {
        btn.disabled = false;
        btn.textContent = "Asignar a Bahía";
    }
}

async function ejecutarAccionUnidad(action, key, triggerBtn) {
    const cita = state.datosCitas[key];
    if (!cita) {
        mostrarToast("La unidad ya no está disponible.", "error");
        return;
    }

    const folio = cita.Folio || key;
    const descUnidad = `${cita.Vehiculo || "Unidad"} (${cita.Placas || folio})`;

    if (action === "abrir-asignar") {
        abrirModalAsignar(key);
        return;
    }

    if (action === "mensaje") {
        abrirModalMensajeLepa({ ...cita, Folio: folio });
        return;
    }

    if (action === "confirmar") {
        triggerBtn.disabled = true;
        try {
            await update(ref(db, `citas_diarias/${key}`), {
                estado_taller: "confirmado",
                hora_confirmacion: horaActualTexto(),
                ts_confirmacion: Date.now()
            });
            mostrarToast("Trabajo aceptado. ¡Éxito en bahía!", "ok");
        } catch (err) {
            console.error(err);
            mostrarToast("No se pudo aceptar el trabajo.", "error");
            triggerBtn.disabled = false;
        }
        return;
    }

    if (action === "rechazar") {
        const ok = await pedirConfirmacion({
            titulo: "Devolver unidad a Recepción",
            mensaje: `¿Seguro que deseas devolver ${descUnidad}? Regresará a la lista de espera del Jefe de Taller.`,
            textoOk: "Sí, devolver",
            variante: "danger"
        });
        if (!ok) return;

        triggerBtn.disabled = true;
        try {
            await update(ref(db, `citas_diarias/${key}`), {
                tecnico: "",
                categoria: "",
                lineas_extra: "",
                adicionales: null,
                hora_asignacion: null,
                hora_confirmacion: null,
                ts_asignacion: null,
                ts_confirmacion: null,
                estado_taller: "rechazado"
            });
            mostrarToast("Unidad devuelta a Recepción.", "");
        } catch (err) {
            console.error(err);
            mostrarToast("No se pudo devolver la unidad.", "error");
            triggerBtn.disabled = false;
        }
        return;
    }

    if (action === "desasignar") {
        const ok = await pedirConfirmacion({
            titulo: "Desasignar vehículo",
            mensaje: `¿Deseas quitar ${descUnidad} al técnico ${nombreTecnico(cita.tecnico)} y devolverlo a Espera?`,
            textoOk: "Desasignar",
            variante: "warn"
        });
        if (!ok) return;

        triggerBtn.disabled = true;
        try {
            await update(ref(db, `citas_diarias/${key}`), {
                tecnico: "",
                categoria: "",
                lineas_extra: "",
                adicionales: null,
                hora_asignacion: null,
                hora_confirmacion: null,
                ts_asignacion: null,
                ts_confirmacion: null,
                estado_taller: ""
            });
            mostrarToast("Unidad regresada a Espera.", "");
        } catch (err) {
            console.error(err);
            mostrarToast("No se pudo desasignar la unidad.", "error");
            triggerBtn.disabled = false;
        }
        return;
    }

    if (action === "terminar") {
        const ok = await pedirConfirmacion({
            titulo: "Finalizar trabajo",
            mensaje: `¿Confirmas que el trabajo en ${descUnidad} está terminado al 100%?`,
            textoOk: "Marcar como terminado",
            variante: "ok"
        });
        if (!ok) return;

        triggerBtn.disabled = true;
        const ahora = Date.now();
        const horaFin = horaActualTexto();
        const registroKpi = {
            ...cita,
            estado_taller: "terminado",
            hora_termino: horaFin,
            ts_termino: ahora
        };

        try {
            await update(ref(db), {
                [`citas_diarias/${key}/estado_taller`]: "terminado",
                [`citas_diarias/${key}/hora_termino`]: horaFin,
                [`citas_diarias/${key}/ts_termino`]: ahora,
                [`kpi_taller/${folio}_${ahora}`]: registroKpi
            });
            mostrarToast("Trabajo finalizado y registrado en KPI.", "ok");
        } catch (err) {
            console.error(err);
            mostrarToast("Error al finalizar el trabajo.", "error");
            triggerBtn.disabled = false;
        }
        return;
    }

    if (action === "revertir") {
        const ok = await pedirConfirmacion({
            titulo: "Revertir a Trabajando",
            mensaje: `¿Deseas regresar ${descUnidad} a la zona de Bahías en estado TRABAJANDO?`,
            textoOk: "Revertir",
            variante: "warn"
        });
        if (!ok) return;

        triggerBtn.disabled = true;
        try {
            await update(ref(db, `citas_diarias/${key}`), {
                estado_taller: "confirmado",
                hora_termino: null,
                ts_termino: null
            });
            mostrarToast("Unidad devuelta a Bahías.", "");
        } catch (err) {
            console.error(err);
            mostrarToast("No se pudo revertir el registro.", "error");
            triggerBtn.disabled = false;
        }
        return;
    }

    if (action === "archivar") {
        const ok = await pedirConfirmacion({
            titulo: "Ocultar del tablero",
            mensaje: `¿Deseas ocultar permanentemente ${descUnidad} de este tablero de taller? (No afectará Prepiking ni el historial KPI).`,
            textoOk: "Ocultar registro",
            variante: "danger"
        });
        if (!ok) return;

        triggerBtn.disabled = true;
        try {
            await update(ref(db, `citas_diarias/${key}`), {
                estado_taller: "archivado"
            });
            mostrarToast("Registro ocultado del tablero.", "");
        } catch (err) {
            console.error(err);
            mostrarToast("No se pudo ocultar el registro.", "error");
            triggerBtn.disabled = false;
        }
    }
}
// #endregion

// #region 10. EVENTOS DE INTERFAZ Y ARRANQUE
function registrarEventos() {
    // Login
    document.getElementById("loginForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const user = document.getElementById("loginUser").value;
        const pin = document.getElementById("loginPin").value.trim();
        const estado = document.getElementById("loginEstado");
        const perfil = USUARIOS[user];

        if (!perfil) {
            estado.className = "portal-aviso error";
            estado.textContent = "Usuario no válido.";
            return;
        }

        if (pin === perfil.pin || pin === PIN_SUPER_ADMIN) {
            estado.textContent = "";
            iniciarSesion(user, pin === PIN_SUPER_ADMIN);
        } else {
            estado.className = "portal-aviso error";
            estado.textContent = "PIN incorrecto. Verifica e intenta de nuevo.";
            document.getElementById("loginPin").value = "";
            document.getElementById("loginPin").focus();
        }
    });

    // Salir
    document.getElementById("btnSalirDock").addEventListener("click", cerrarSesion);
    document.getElementById("btnSalirBar").addEventListener("click", cerrarSesion);

    // Mensajería Oficial de Lepa
    document.getElementById("btnMensajesDock").addEventListener("click", abrirBandejaMensajesLepa);
    document.getElementById("btnMensajesBar").addEventListener("click", abrirBandejaMensajesLepa);

    // Cambio de vistas (Dock + Cápsula superior)
    document.querySelectorAll("[data-view]").forEach(btn => {
        btn.addEventListener("click", () => cambiarVista(btn.dataset.view));
    });

    // Retraer dock
    const dockMenu = document.getElementById("dockMenu");
    const areaTrabajo = document.getElementById("areaTrabajo");
    document.getElementById("btnToggleDock").addEventListener("click", () => {
        const escondido = dockMenu.classList.toggle("escondido");
        areaTrabajo.classList.toggle("dock-oculto", escondido);
    });

    // Panel de zoom
    const configPanel = document.getElementById("configPanel");
    const toggleConfig = () => configPanel.classList.toggle("oculto");
    document.getElementById("btnConfigTabla").addEventListener("click", toggleConfig);
    document.getElementById("btnConfigTablaBar").addEventListener("click", toggleConfig);
    document.getElementById("configCerrar").addEventListener("click", () => configPanel.classList.add("oculto"));

    // Filtros Recepción
    document.getElementById("filtroEsperaPills").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-filter-espera]");
        if (!btn) return;
        state.filtroEspera = btn.dataset.filterEspera;
        document.querySelectorAll("[data-filter-espera]").forEach(b => b.classList.toggle("activo", b === btn));
        renderizarTaller();
    });

    // Filtros Bahías
    document.getElementById("filtroBahiasEstado").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-filter-bahia]");
        if (!btn) return;
        state.filtroBahiaEstado = btn.dataset.filterBahia;
        document.querySelectorAll("[data-filter-bahia]").forEach(b => b.classList.toggle("activo", b === btn));
        renderizarTaller();
    });

    document.getElementById("filtroBahiasTecnico").addEventListener("change", (e) => {
        state.filtroBahiaTecnico = e.target.value;
        renderizarTaller();
    });

    // Buscador y filtro KPI (con debounce ligero)
    let searchTimer = null;
    document.getElementById("kpiSearch").addEventListener("input", (e) => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            state.kpiSearch = e.target.value;
            renderizarTaller();
        }, 120);
    });

    document.getElementById("kpiTechFilter").addEventListener("change", (e) => {
        state.kpiTechFilter = e.target.value;
        renderizarTaller();
    });

    // Controles Destajo Semanal
    document.getElementById("destajoSemanaSelect").addEventListener("change", (e) => {
        state.destajoSemanaId = e.target.value;
        renderizarDestajo();
    });

    document.getElementById("destajoTechFilter").addEventListener("change", (e) => {
        state.destajoTechFilter = e.target.value;
        renderizarDestajo();
    });

    // Delegación única para botones de tarjetas y tabla KPI
    document.getElementById("areaTrabajo").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-action][data-key]");
        if (!btn || btn.disabled) return;
        ejecutarAccionUnidad(btn.dataset.action, btn.dataset.key, btn);
    });

    // Modal Asignar
    document.getElementById("formAsignar").addEventListener("submit", guardarAsignacion);
    document.getElementById("btnCerrarAsignar").addEventListener("click", cerrarModalAsignar);
    document.getElementById("btnCancelarAsignar").addEventListener("click", cerrarModalAsignar);
    document.getElementById("asigAdicionalesGrid").addEventListener("change", (e) => {
        const chk = e.target.closest("input[type='checkbox']");
        if (!chk) return;
        chk.closest(".chip-check")?.classList.toggle("activo", chk.checked);
    });

    // Modal Admin Adicionales
    document.getElementById("btnAdminAdicionalesDock").addEventListener("click", abrirModalAdicionales);
    document.getElementById("btnAdminAdicionalesBar").addEventListener("click", abrirModalAdicionales);
    const cerrarAdicionales = () => document.getElementById("modalAdicionales").classList.remove("abierto");
    document.getElementById("btnCerrarAdicionales").addEventListener("click", cerrarAdicionales);
    document.getElementById("btnListoAdicionales").addEventListener("click", cerrarAdicionales);

    document.getElementById("formNuevoAdicional").addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("inputNuevoAdicional");
        const err = document.getElementById("adicionalError");
        const nombre = input.value.trim();

        if (!nombre) {
            err.className = "portal-aviso error";
            err.textContent = "Escribe el nombre del trabajo adicional.";
            return;
        }
        const existe = state.listaAdicionales.some(item => item.toLowerCase() === nombre.toLowerCase());
        if (existe) {
            err.className = "portal-aviso error";
            err.textContent = "Ese adicional ya existe en el catálogo.";
            return;
        }

        const btn = document.getElementById("btnGuardarAdicional");
        btn.disabled = true;
        const nuevaLista = [...state.listaAdicionales, nombre];
        try {
            await set(ref(db, "config_taller/adicionales"), nuevaLista);
            input.value = "";
            err.className = "portal-aviso ok";
            err.textContent = "Adicional agregado.";
        } catch (ex) {
            console.error(ex);
            err.className = "portal-aviso error";
            err.textContent = "No se pudo guardar en Firebase.";
        } finally {
            btn.disabled = false;
            input.focus();
        }
    });

    document.getElementById("listaAdicionalesAdmin").addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-del-adicional]");
        if (!btn) return;
        const idx = parseInt(btn.dataset.delAdicional, 10);
        if (Number.isNaN(idx) || idx < 0 || idx >= state.listaAdicionales.length) return;

        btn.disabled = true;
        const nuevaLista = state.listaAdicionales.filter((_, i) => i !== idx);
        try {
            await set(ref(db, "config_taller/adicionales"), nuevaLista);
            mostrarToast("Adicional eliminado.", "");
        } catch (ex) {
            console.error(ex);
            mostrarToast("No se pudo eliminar el adicional.", "error");
            btn.disabled = false;
        }
    });

    // Modal Confirmación
    document.getElementById("btnConfirmOk").addEventListener("click", () => cerrarConfirmacion(true));
    document.getElementById("btnConfirmCancel").addEventListener("click", () => cerrarConfirmacion(false));

    // Cerrar modales al hacer clic fuera o con Escape
    document.querySelectorAll(".fondo-modal").forEach(overlay => {
        overlay.addEventListener("click", (e) => {
            if (e.target !== overlay) return;
            if (overlay.id === "modalConfirm") cerrarConfirmacion(false);
            else if (overlay.id === "modalAsignar") cerrarModalAsignar();
            else overlay.classList.remove("abierto");
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (document.getElementById("modalConfirm").classList.contains("abierto")) cerrarConfirmacion(false);
        else if (document.getElementById("modalAsignar").classList.contains("abierto")) cerrarModalAsignar();
        else if (document.getElementById("modalAdicionales").classList.contains("abierto")) {
            document.getElementById("modalAdicionales").classList.remove("abierto");
        }
        configPanel.classList.add("oculto");
    });
}

function arrancar() {
    poblarSelectores();
    inicializarZoom();
    registrarEventos();

    // Restaurar sesión previa si existe
    try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
            const sesion = JSON.parse(raw);
            if (sesion?.userRole && USUARIOS[sesion.userRole]) {
                iniciarSesion(sesion.userRole, Boolean(sesion.isSuperAdmin));
                return;
            }
        }
    } catch { /* sin sesión previa */ }

    document.getElementById("loginPin").focus();
}

arrancar();
// #endregion
