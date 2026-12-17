// ============================================================================
// MENSAJERÍA OFICIAL DE LEPA — PROGRESO DE TRABAJO (TÉCNICOS Y ASESOR TÉCNICO)
// Comunicación bidireccional en tiempo real con Prepiking (Asesores de Servicio)
// Incluye: Ventana central bloqueante, sonido suave, dictado por voz (es-MX),
// respuestas rápidas, historial del día y guía de fase de prueba.
// ============================================================================
import { ref, onValue, push, set, update } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-database.js";

const DESTINATARIOS = [
    { id: "asesor:jared",   nombre: "Luis Jared · Asesor de Servicio", grupo: "Asesores de Servicio" },
    { id: "asesor:eugenia", nombre: "Eugenia Narcia · Asesora de Servicio", grupo: "Asesores de Servicio" },
    { id: "taller:jefe",    nombre: "Jefe de Taller · Asesor Técnico", grupo: "Taller" },
    { id: "taller:daniel",  nombre: "Daniel · Técnico", grupo: "Taller" },
    { id: "taller:jorge",   nombre: "Jorge · Técnico", grupo: "Taller" },
    { id: "taller:luis",    nombre: "Luis · Técnico", grupo: "Taller" }
];

const CHIPS_ENVIAR_TEC = [
    "Requiere cotización adicional",
    "Falta refacción para continuar",
    "Necesito autorización del cliente",
    "Unidad lista para entrega",
    "Favor de pasar a bahía"
];

const CHIPS_RESPUESTA = [
    "Enterado, ya lo reviso",
    "Voy para allá en un momento",
    "Ya le aviso al cliente",
    "Autorizado, adelante",
    "Gracias, recibido"
];

let dbRef = null;
let miId = "";
let miNombre = "";
let esJefe = false;
let onToastCb = null;
let unsubMensajes = null;

let mensajesCache = [];
let colaBloqueo = [];
let mensajeBloqueoActivo = null;
let sonidoYaTocadoIds = new Set();
let contextoEnvio = null;

let domMontado = false;
let reconocimientoActivo = null;

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function horaAhora() {
    return new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function detectarAsesorId(asesorTexto) {
    const up = String(asesorTexto || "").toUpperCase();
    if (up.includes("JARED")) return "asesor:jared";
    if (up.includes("EUGENIA")) return "asesor:eugenia";
    return "asesor:jared";
}

function nombreDestinoPorId(id) {
    return DESTINATARIOS.find(d => d.id === id)?.nombre || id;
}

// #region 1. SONIDO SUAVE (WEB AUDIO API) Y LEPA SVG
function reproducirChimeLepa() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const notas = [659.25, 880]; // Mi5 -> La5 suave
        notas.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = freq;
            const t0 = ctx.currentTime + i * 0.14;
            gain.gain.setValueAtTime(0.001, t0);
            gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.34);
        });
    } catch { /* navegador bloqueó audio automático sin gesto previo */ }
}

function svgLepaMensajero(alerta = true) {
    const ink = "#3a2630";
    const ojos = alerta
        ? `<circle cx="45" cy="49" r="6.6" fill="#261921"/><circle cx="43" cy="46.8" r="2.3" fill="#fff"/>
           <circle cx="75" cy="49" r="6.6" fill="#261921"/><circle cx="73" cy="46.8" r="2.3" fill="#fff"/>`
        : `<path d="M39 50 Q45 43.5 51 50" stroke="#261921" stroke-width="3" stroke-linecap="round" fill="none"/>
           <path d="M69 50 Q75 43.5 81 50" stroke="#261921" stroke-width="3" stroke-linecap="round" fill="none"/>`;
    const badge = alerta
        ? `<circle cx="98" cy="20" r="11" fill="#b83227" stroke="#fff" stroke-width="2"/><text x="98" y="25" text-anchor="middle" font-size="14" font-weight="900" fill="#fff">!</text>`
        : `<circle cx="98" cy="20" r="11" fill="#256d47" stroke="#fff" stroke-width="2"/><text x="98" y="25" text-anchor="middle" font-size="13" font-weight="900" fill="#fff">✓</text>`;
    return `
        <svg viewBox="6 8 108 80" width="66" height="50" aria-hidden="true">
            <path d="M29 36 C15 24, 10 31, 22 41" fill="#ff5c8d" stroke="${ink}" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M25 46 C8 42, 7 52, 23 53" fill="#ff5c8d" stroke="${ink}" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M91 36 C105 24, 110 31, 98 41" fill="#ff5c8d" stroke="${ink}" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M95 46 C112 42, 113 52, 97 53" fill="#ff5c8d" stroke="${ink}" stroke-width="2.3" stroke-linejoin="round"/>
            <ellipse cx="60" cy="49" rx="35" ry="29" fill="#ffd2e0" stroke="${ink}" stroke-width="2.6"/>
            <ellipse cx="34" cy="56" rx="5.5" ry="3.2" fill="#ff7aa8" opacity="0.72"/>
            <ellipse cx="86" cy="56" rx="5.5" ry="3.2" fill="#ff7aa8" opacity="0.72"/>
            ${ojos}
            <path d="M53 58 Q60 64 67 58" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" fill="none"/>
            ${badge}
        </svg>
    `;
}
// #endregion

// #region 2. DICTADO DE VOZ A TEXTO (WEB SPEECH API es-MX)
function soportaVoz() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function detenerDictado() {
    if (reconocimientoActivo) {
        try { reconocimientoActivo.stop(); } catch { /* noop */ }
        reconocimientoActivo = null;
    }
    document.querySelectorAll(".btn-voz-lepa").forEach(b => {
        b.classList.remove("escuchando");
        b.querySelector(".voz-lbl").textContent = "Dictar por voz";
    });
}

function toggleDictadoEnInput(textareaEl, btnEl, estadoEl) {
    if (!soportaVoz()) {
        if (estadoEl) estadoEl.textContent = "Tu navegador no soporta dictado de voz. Usa Chrome o Edge, o escribe el mensaje.";
        return;
    }

    if (reconocimientoActivo) {
        detenerDictado();
        if (estadoEl) estadoEl.textContent = "Dictado detenido.";
        return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = "es-MX";
    rec.continuous = false;
    rec.interimResults = true;

    const baseTexto = textareaEl.value.trim();
    reconocimientoActivo = rec;
    btnEl.classList.add("escuchando");
    btnEl.querySelector(".voz-lbl").textContent = "Escuchando... (toca para parar)";
    if (estadoEl) estadoEl.textContent = "Habla claro cerca del micrófono...";

    rec.onresult = (event) => {
        let trans = "";
        for (let i = 0; i < event.results.length; i++) {
            trans += event.results[i][0].transcript;
        }
        textareaEl.value = baseTexto ? `${baseTexto} ${trans.trim()}` : trans.trim();
    };

    rec.onerror = (event) => {
        const msg = event.error === "not-allowed"
            ? "Permiso de micrófono bloqueado. Habilítalo en el navegador."
            : (event.error === "no-speech" ? "No se detectó voz. Intenta de nuevo." : `Error de voz (${event.error}).`);
        if (estadoEl) estadoEl.textContent = msg;
        detenerDictado();
    };

    rec.onend = () => {
        detenerDictado();
        if (estadoEl && estadoEl.textContent.includes("Habla claro")) {
            estadoEl.textContent = "Texto transcrito. Puedes editarlo o enviarlo.";
        }
    };

    try {
        rec.start();
    } catch {
        detenerDictado();
    }
}
// #endregion

// #region 3. DOM DE MODALES (ENVIAR, BLOQUEANTE ENTRANTE, HISTORIAL Y GUÍA DE PRUEBA)
function montarDomMensajeria() {
    if (domMontado) return;
    domMontado = true;

    const wrap = document.createElement("div");
    wrap.id = "lepaMensajeriaRoot";
    wrap.innerHTML = `
        <!-- 1. Modal Redactar Mensaje Oficial (con Dictado por Voz) -->
        <div id="modalLepaEnviar" class="fondo-modal" role="dialog" aria-modal="true" aria-labelledby="lepaEnvTitulo">
            <div class="caja-modal lepa-msg-modal">
                <div class="modal-head">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span>${svgLepaMensajero(false)}</span>
                        <div>
                            <h3 id="lepaEnvTitulo">Mensaje Oficial de Lepa</h3>
                            <p id="lepaEnvContexto" class="modal-sub">Envía un aviso inmediato con alerta en pantalla.</p>
                        </div>
                    </div>
                    <button type="button" class="btn-cerrar-x" id="btnCerrarLepaEnv" aria-label="Cerrar">✕</button>
                </div>

                <form id="formLepaEnviar" autocomplete="off">
                    <label class="portal-etiqueta" for="lepaEnvDestino">Para</label>
                    <select id="lepaEnvDestino" class="portal-campo"></select>

                    <label class="portal-etiqueta">Mensajes rápidos</label>
                    <div class="lepa-chips-rapidos" id="lepaEnvChips">
                        ${CHIPS_ENVIAR_TEC.map(t => `<button type="button" class="lepa-chip-msg" data-chip-env="${esc(t)}">${esc(t)}</button>`).join("")}
                    </div>

                    <div class="lepa-voz-head">
                        <label class="portal-etiqueta" for="lepaEnvTexto" style="margin:0;">Mensaje *</label>
                        <button type="button" class="btn-voz-lepa" id="btnVozEnviar">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="16" height="16"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
                            <span class="voz-lbl">Dictar por voz</span>
                        </button>
                    </div>
                    <textarea id="lepaEnvTexto" class="lepa-textarea" rows="3" placeholder="Dicta con el botón de voz o escribe aquí tu mensaje..."></textarea>
                    <div id="lepaEnvVozEstado" class="lepa-voz-estado"></div>

                    <div class="modal-actions">
                        <button type="button" class="btn-pildora" id="btnCancelLepaEnv">Cancelar</button>
                        <button type="submit" class="btn-oscuro" id="btnSubmitLepaEnv">Enviar Aviso Oficial</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- 2. VENTANA CENTRAL BLOQUEANTE (OBLIGA A ATENDER O RESPONDER) -->
        <div id="modalLepaBloqueo" class="lepa-bloqueo-overlay" role="alertdialog" aria-modal="true" aria-labelledby="lepaBloqTitulo">
            <div class="lepa-bloqueo-card">
                <div class="lepa-bloqueo-banner">
                    <span id="lepaBloqAvatar">${svgLepaMensajero(true)}</span>
                    <div style="flex:1; min-width:0;">
                        <div class="lepa-bloqueo-tag" id="lepaBloqCola">MENSAJE OFICIAL DE LEPA · REQUIERE ATENCIÓN</div>
                        <h2 id="lepaBloqTitulo">Nuevo mensaje recibido</h2>
                        <div class="lepa-bloqueo-meta" id="lepaBloqMeta"></div>
                    </div>
                </div>

                <div class="lepa-bloqueo-vehiculo oculto" id="lepaBloqVehiculo"></div>

                <div class="lepa-bloqueo-texto" id="lepaBloqTexto"></div>

                <div class="lepa-bloqueo-resp-wrap">
                    <div class="lepa-voz-head" style="margin-bottom:6px;">
                        <span class="portal-etiqueta" style="margin:0;">Responder (opcional)</span>
                        <button type="button" class="btn-voz-lepa" id="btnVozResponder">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="16" height="16"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
                            <span class="voz-lbl">Dictar por voz</span>
                        </button>
                    </div>

                    <div class="lepa-chips-rapidos" id="lepaBloqChips">
                        ${CHIPS_RESPUESTA.map(t => `<button type="button" class="lepa-chip-msg" data-chip-resp="${esc(t)}">${esc(t)}</button>`).join("")}
                    </div>

                    <textarea id="lepaBloqRespInput" class="lepa-textarea" rows="2" placeholder="Escribe o dicta una respuesta para devolver aviso al remitente..."></textarea>
                    <div id="lepaBloqVozEstado" class="lepa-voz-estado"></div>
                </div>

                <div class="lepa-bloqueo-actions">
                    <button type="button" class="btn-pildora lepa-btn-enterado" id="btnLepaEnterado">✓ Enterado / Atendido</button>
                    <button type="button" class="btn-oscuro lepa-btn-responder" id="btnLepaResponder">Enviar Respuesta y Cerrar</button>
                </div>
            </div>
        </div>

        <!-- 3. Modal Historial / Bandeja de Mensajes del Día -->
        <div id="modalLepaBandeja" class="fondo-modal" role="dialog" aria-modal="true">
            <div class="caja-modal lepa-msg-modal">
                <div class="modal-head">
                    <div>
                        <h3>Mensajería Oficial de Lepa</h3>
                        <p class="modal-sub">Historial reciente de avisos y respuestas con Asesores y Taller.</p>
                    </div>
                    <button type="button" class="btn-cerrar-x" id="btnCerrarBandeja" aria-label="Cerrar">✕</button>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
                    <button type="button" class="btn-oscuro" id="btnNuevoDesdeBandeja">+ Nuevo Mensaje</button>
                    <button type="button" class="btn-pildora" id="btnAbrirGuiaDesdeBandeja">¿Cómo funciona?</button>
                </div>
                <div id="lepaBandejaLista" class="lepa-bandeja-lista"></div>
            </div>
        </div>

        <!-- 4. Guía de Fase de Prueba explicada por Lepa -->
        <div id="modalLepaGuia" class="fondo-modal" role="dialog" aria-modal="true">
            <div class="caja-modal lepa-msg-modal">
                <div class="modal-head">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span>${svgLepaMensajero(false)}</span>
                        <div>
                            <h3>¡Hola! Soy Lepa · Fase de Prueba</h3>
                            <p class="modal-sub">Te explico en 30 segundos qué puedes hacer con mi mensajería oficial.</p>
                        </div>
                    </div>
                    <button type="button" class="btn-cerrar-x" id="btnCerrarGuia" aria-label="Cerrar">✕</button>
                </div>
                <div id="lepaGuiaContenido" class="lepa-guia-pasos"></div>
                <div class="modal-actions">
                    <button type="button" class="btn-oscuro" id="btnEntendidoGuia" style="width:100%;">¡Entendido, vamos a probarlo!</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(wrap);

    // Eventos Modal Enviar
    const cerrarEnviar = () => {
        detenerDictado();
        document.getElementById("modalLepaEnviar").classList.remove("abierto");
    };
    document.getElementById("btnCerrarLepaEnv").addEventListener("click", cerrarEnviar);
    document.getElementById("btnCancelLepaEnv").addEventListener("click", cerrarEnviar);
    document.getElementById("modalLepaEnviar").addEventListener("click", (e) => {
        if (e.target.id === "modalLepaEnviar") cerrarEnviar();
    });

    document.getElementById("lepaEnvChips").addEventListener("click", (e) => {
        const chip = e.target.closest("[data-chip-env]");
        if (!chip) return;
        const ta = document.getElementById("lepaEnvTexto");
        ta.value = ta.value.trim() ? `${ta.value.trim()}. ${chip.dataset.chipEnv}` : chip.dataset.chipEnv;
        ta.focus();
    });

    document.getElementById("btnVozEnviar").addEventListener("click", (e) => {
        toggleDictadoEnInput(
            document.getElementById("lepaEnvTexto"),
            e.currentTarget,
            document.getElementById("lepaEnvVozEstado")
        );
    });

    document.getElementById("formLepaEnviar").addEventListener("submit", async (e) => {
        e.preventDefault();
        detenerDictado();
        const destino = document.getElementById("lepaEnvDestino").value;
        const texto = document.getElementById("lepaEnvTexto").value.trim();
        const est = document.getElementById("lepaEnvVozEstado");

        if (!destino || !texto) {
            est.textContent = "Selecciona el destinatario y escribe o dicta un mensaje.";
            return;
        }

        const btn = document.getElementById("btnSubmitLepaEnv");
        btn.disabled = true;
        btn.textContent = "Enviando...";
        try {
            await enviarMensajeOficial({
                para: destino,
                texto,
                cita: contextoEnvio
            });
            cerrarEnviar();
            if (typeof onToastCb === "function") {
                onToastCb(`Aviso oficial enviado a ${nombreDestinoPorId(destino)}.`, "ok");
            }
        } catch (err) {
            console.error(err);
            est.textContent = "Error al enviar. Revisa tu conexión.";
        } finally {
            btn.disabled = false;
            btn.textContent = "Enviar Aviso Oficial";
        }
    });

    // Eventos Ventana Bloqueante (NO se cierra con backdrop ni Escape)
    document.getElementById("lepaBloqChips").addEventListener("click", (e) => {
        const chip = e.target.closest("[data-chip-resp]");
        if (!chip) return;
        document.getElementById("lepaBloqRespInput").value = chip.dataset.chipResp;
    });

    document.getElementById("btnVozResponder").addEventListener("click", (e) => {
        toggleDictadoEnInput(
            document.getElementById("lepaBloqRespInput"),
            e.currentTarget,
            document.getElementById("lepaBloqVozEstado")
        );
    });

    document.getElementById("btnLepaEnterado").addEventListener("click", () => atenderMensajeActivo(false));
    document.getElementById("btnLepaResponder").addEventListener("click", () => atenderMensajeActivo(true));

    // Eventos Bandeja
    const cerrarBandeja = () => document.getElementById("modalLepaBandeja").classList.remove("abierto");
    document.getElementById("btnCerrarBandeja").addEventListener("click", cerrarBandeja);
    document.getElementById("modalLepaBandeja").addEventListener("click", (e) => {
        if (e.target.id === "modalLepaBandeja") cerrarBandeja();
    });
    document.getElementById("btnNuevoDesdeBandeja").addEventListener("click", () => {
        cerrarBandeja();
        abrirModalMensajeLepa(null);
    });
    document.getElementById("btnAbrirGuiaDesdeBandeja").addEventListener("click", () => {
        cerrarBandeja();
        abrirGuiaFasePrueba(true);
    });

    // Eventos Guía Fase de Prueba
    const cerrarGuia = () => {
        document.getElementById("modalLepaGuia").classList.remove("abierto");
        try { localStorage.setItem(`lepa_guia_taller_v1_${miId}`, "1"); } catch { /* noop */ }
    };
    document.getElementById("btnCerrarGuia").addEventListener("click", cerrarGuia);
    document.getElementById("btnEntendidoGuia").addEventListener("click", cerrarGuia);
}
// #endregion

// #region 4. ENVÍO, RECEPCIÓN BLOQUEANTE Y BANDEJA
async function enviarMensajeOficial({ para, texto, cita = null, esRespuestaDe = "" }) {
    if (!dbRef || !miId) throw new Error("Sin sesión activa");
    const newRef = push(ref(dbRef, "mensajes_lepa"));
    const id = newRef.key;
    const payload = {
        id,
        de: miId,
        deNombre: miNombre,
        para,
        paraNombre: nombreDestinoPorId(para),
        folio: String(cita?.Folio || cita?.folio || ""),
        vehiculo: String(cita?.Vehiculo || cita?.vehiculo || ""),
        placas: String(cita?.Placas || cita?.placas || ""),
        cliente: String(cita?.Cliente || cita?.cliente || ""),
        texto,
        esRespuestaDe,
        estado: "pendiente",
        ts: Date.now(),
        hora: horaAhora(),
        atendidoTs: null,
        respuestaTexto: ""
    };
    await set(newRef, payload);
    return id;
}

function mostrarSiguienteBloqueo() {
    const overlay = document.getElementById("modalLepaBloqueo");
    if (!overlay) return;

    if (colaBloqueo.length === 0) {
        mensajeBloqueoActivo = null;
        detenerDictado();
        overlay.classList.remove("abierto");
        return;
    }

    const msg = colaBloqueo[0];
    mensajeBloqueoActivo = msg;

    document.getElementById("lepaBloqCola").textContent =
        colaBloqueo.length > 1
            ? `MENSAJE OFICIAL DE LEPA (${colaBloqueo.length} PENDIENTES) · REQUIERE ATENCIÓN`
            : "MENSAJE OFICIAL DE LEPA · REQUIERE ATENCIÓN";

    document.getElementById("lepaBloqTitulo").textContent = msg.esRespuestaDe
        ? `Respuesta de ${msg.deNombre || msg.de}`
        : `Mensaje de ${msg.deNombre || msg.de}`;

    document.getElementById("lepaBloqMeta").textContent = `Enviado a las ${msg.hora || "-"}`;

    const vehBox = document.getElementById("lepaBloqVehiculo");
    if (msg.vehiculo || msg.placas || msg.folio) {
        vehBox.classList.remove("oculto");
        vehBox.innerHTML = `
            <strong>${esc(msg.vehiculo || "Unidad")}</strong>
            ${msg.placas ? `<span class="placa-pill">${esc(msg.placas)}</span>` : ""}
            ${msg.folio ? `<span>Folio ${esc(msg.folio)}</span>` : ""}
            ${msg.cliente ? `<span>· ${esc(msg.cliente)}</span>` : ""}
        `;
    } else {
        vehBox.classList.add("oculto");
    }

    document.getElementById("lepaBloqTexto").textContent = msg.texto || "";
    document.getElementById("lepaBloqRespInput").value = "";
    document.getElementById("lepaBloqVozEstado").textContent = "";

    overlay.classList.add("abierto");

    if (!sonidoYaTocadoIds.has(msg.id)) {
        sonidoYaTocadoIds.add(msg.id);
        reproducirChimeLepa();
    }
}

async function atenderMensajeActivo(conRespuesta) {
    if (!mensajeBloqueoActivo || !dbRef) return;
    detenerDictado();

    const msg = mensajeBloqueoActivo;
    const respTexto = document.getElementById("lepaBloqRespInput").value.trim();

    if (conRespuesta && !respTexto) {
        document.getElementById("lepaBloqVozEstado").textContent = "Escribe o dicta tu respuesta (o presiona Enterado).";
        return;
    }

    const btnEnt = document.getElementById("btnLepaEnterado");
    const btnRes = document.getElementById("btnLepaResponder");
    btnEnt.disabled = true;
    btnRes.disabled = true;

    try {
        await update(ref(dbRef, `mensajes_lepa/${msg.id}`), {
            estado: "atendido",
            atendidoTs: Date.now(),
            atendidoHora: horaAhora(),
            respuestaTexto: conRespuesta ? respTexto : "Enterado / Atendido"
        });

        // Si respondió con texto, disparar aviso oficial de vuelta al remitente original
        if (conRespuesta && respTexto && msg.de && msg.de !== miId) {
            await enviarMensajeOficial({
                para: msg.de,
                texto: respTexto,
                cita: {
                    Folio: msg.folio,
                    Vehiculo: msg.vehiculo,
                    Placas: msg.placas,
                    Cliente: msg.cliente
                },
                esRespuestaDe: msg.id
            });
        }

        colaBloqueo = colaBloqueo.filter(m => m.id !== msg.id);
        mostrarSiguienteBloqueo();
        if (typeof onToastCb === "function") {
            onToastCb(conRespuesta ? "Respuesta oficial enviada." : "Mensaje marcado como atendido.", "ok");
        }
    } catch (err) {
        console.error("Error atendiendo mensaje:", err);
        document.getElementById("lepaBloqVozEstado").textContent = "Error de conexión al confirmar. Reintenta.";
    } finally {
        btnEnt.disabled = false;
        btnRes.disabled = false;
    }
}

function renderizarBandeja() {
    const cont = document.getElementById("lepaBandejaLista");
    if (!cont) return;

    const mios = mensajesCache
        .filter(m => m.de === miId || m.para === miId)
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 35);

    if (mios.length === 0) {
        cont.innerHTML = `<div class="empty-state">Sin mensajes oficiales registrados hoy.</div>`;
        return;
    }

    cont.innerHTML = mios.map(m => {
        const enviadoPorMi = m.de === miId;
        const estCls = m.estado === "atendido" ? "terminado" : "confirmado";
        const estTxt = m.estado === "atendido"
            ? `Atendido ${m.atendidoHora || ""}${m.respuestaTexto ? ` · "${m.respuestaTexto}"` : ""}`
            : "Pendiente de leer";
        return `
            <div class="lepa-bandeja-item ${enviadoPorMi ? "propio" : "recibido"}">
                <div class="lepa-bandeja-top">
                    <span>${enviadoPorMi ? `Para: <strong>${esc(m.paraNombre || m.para)}</strong>` : `De: <strong>${esc(m.deNombre || m.de)}</strong>`}</span>
                    <span class="kpi-sub-txt">${esc(m.hora || "")}</span>
                </div>
                ${(m.vehiculo || m.placas) ? `<div class="kpi-sub-txt">${esc(m.vehiculo)} · ${esc(m.placas)} ${m.folio ? `· Fol ${esc(m.folio)}` : ""}</div>` : ""}
                <div class="lepa-bandeja-txt">${esc(m.texto)}</div>
                <div style="margin-top:4px;"><span class="status-pill ${estCls}">${esc(estTxt)}</span></div>
            </div>
        `;
    }).join("");
}
// #endregion

// #region 5. API PÚBLICA
export function abrirModalMensajeLepa(cita = null) {
    if (!domMontado) montarDomMensajeria();
    contextoEnvio = cita;

    const sel = document.getElementById("lepaEnvDestino");
    const opciones = DESTINATARIOS.filter(d => d.id !== miId);
    sel.innerHTML = opciones.map(d => `<option value="${d.id}">${esc(d.nombre)}</option>`).join("");

    // Pre-seleccionar destinatario inteligente según el vehículo
    if (cita) {
        if (esJefe && cita.tecnico) {
            const techDest = `taller:${String(cita.tecnico).trim().toLowerCase()}`;
            if (opciones.some(o => o.id === techDest)) sel.value = techDest;
        } else {
            sel.value = detectarAsesorId(cita.Asesor);
        }
        document.getElementById("lepaEnvContexto").textContent =
            `${cita.Vehiculo || "Unidad"} · ${cita.Placas || "S/P"} · Folio ${cita.Folio || "-"}`;
    } else {
        document.getElementById("lepaEnvContexto").textContent =
            "El aviso aparecerá al centro de la pantalla del destinatario hasta que lo atienda.";
    }

    document.getElementById("lepaEnvTexto").value = "";
    document.getElementById("lepaEnvVozEstado").textContent = soportaVoz()
        ? "Tip: Toca 'Dictar por voz' si tienes las manos ocupadas."
        : "";
    document.getElementById("modalLepaEnviar").classList.add("abierto");
}

export function abrirBandejaMensajesLepa() {
    if (!domMontado) montarDomMensajeria();
    renderizarBandeja();
    document.getElementById("modalLepaBandeja").classList.add("abierto");
}

export function abrirGuiaFasePrueba(forzar = false) {
    if (!domMontado || !miId) return;
    if (!forzar) {
        try {
            if (localStorage.getItem(`lepa_guia_taller_v1_${miId}`) === "1") return;
        } catch { /* noop */ }
    }

    const pasos = esJefe
        ? [
            { num: "1", tit: "Mensajería Oficial con Asesores y Técnicos", txt: "En cualquier unidad (Recepción o Bahías) toca 'Mensaje' para enviar un aviso oficial al Asesor del carro (Jared / Eugenia) o directo al Técnico." },
            { num: "2", tit: "Ventana bloqueante garantizada", txt: "Cuando te envíen un mensaje desde Prepiking o Bahía, aparecerá una ventana grande al centro con sonido suave hasta que la atiendas o respondas." },
            { num: "3", tit: "Dictado por Voz + Historial", txt: "Usa el botón de micrófono para dictar sin escribir y revisa todo el historial desde el botón de Mensajes o desde mi panel." }
        ]
        : [
            { num: "1", tit: "Avisa al Asesor sin salir de bahía", txt: "En el carro que estás trabajando (o por aceptar) toca 'Mensaje al Asesor'. Al asesor le saldrá una ventana grande en su pantalla hasta que lo lea y te responda." },
            { num: "2", tit: "Dictado por Voz (manos libres)", txt: "Toca el botón 'Dictar por voz' 🎤 y habla claro: lo que digas se convierte en texto automáticamente para que no tengas que teclear con las manos sucias." },
            { num: "3", tit: "Respuestas rápidas y Mi Pago Semanal", txt: "Cuando el asesor o Jefe de Taller te escriba, puedes responder con 1 toque o con voz. Además revisa tu pago semanal y reta al equipo en Juegos con Lepa." }
        ];

    document.getElementById("lepaGuiaContenido").innerHTML = pasos.map(p => `
        <div class="lepa-guia-item">
            <span class="lepa-guia-num">${p.num}</span>
            <div>
                <strong>${esc(p.tit)}</strong>
                <p>${esc(p.txt)}</p>
            </div>
        </div>
    `).join("");

    document.getElementById("modalLepaGuia").classList.add("abierto");
}

export function iniciarMensajeriaLepa({ db, userRole, userName, esJefeTaller, onToast }) {
    detenerMensajeriaLepa();
    dbRef = db;
    miId = `taller:${String(userRole || "").toLowerCase()}`;
    miNombre = esJefeTaller ? `${userName} (Asesor Técnico)` : `${userName} (Técnico)`;
    esJefe = Boolean(esJefeTaller);
    onToastCb = onToast;

    montarDomMensajeria();

    unsubMensajes = onValue(ref(dbRef, "mensajes_lepa"), (snap) => {
        const raw = snap.val() || {};
        mensajesCache = Object.entries(raw)
            .map(([k, v]) => (v ? { ...v, id: v.id || k } : null))
            .filter(Boolean);

        // Filtrar mensajes pendientes dirigidos a mí (últimas 48 horas para no revivir basura vieja)
        const limite = Date.now() - 48 * 3600 * 1000;
        colaBloqueo = mensajesCache
            .filter(m => m.para === miId && m.estado === "pendiente" && (m.ts || Date.now()) >= limite)
            .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        mostrarSiguienteBloqueo();

        if (document.getElementById("modalLepaBandeja")?.classList.contains("abierto")) {
            renderizarBandeja();
        }
    }, (err) => console.error("Error escuchando mensajes_lepa:", err));

    // Mostrar guía de fase de prueba 1 vez por usuario
    setTimeout(() => {
        if (miId && colaBloqueo.length === 0) abrirGuiaFasePrueba(false);
    }, 1500);
}

export function detenerMensajeriaLepa() {
    detenerDictado();
    if (unsubMensajes) {
        try { unsubMensajes(); } catch { /* noop */ }
        unsubMensajes = null;
    }
    mensajesCache = [];
    colaBloqueo = [];
    mensajeBloqueoActivo = null;
    miId = "";
    document.getElementById("modalLepaBloqueo")?.classList.remove("abierto");
    document.getElementById("modalLepaEnviar")?.classList.remove("abierto");
    document.getElementById("modalLepaBandeja")?.classList.remove("abierto");
    document.getElementById("modalLepaGuia")?.classList.remove("abierto");
}
// #endregion
