// #region 1. CONFIGURACIÓN DE JUEGOS ESTILO POU CON LEPA + RANKING FIREBASE
import { ref, onValue, set } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-database.js";

const PALETAS = {
    rosita:  { piel: "#ffd2e0", branquia: "#ff5c8d", mejilla: "#ff7aa8" },
    dorado:  { piel: "#ffe79e", branquia: "#ff9b19", mejilla: "#ff8fa3" },
    lavanda: { piel: "#e5d4ff", branquia: "#9966ff", mejilla: "#ff8fab" },
    menta:   { piel: "#c5f3e6", branquia: "#24b596", mejilla: "#ff8fa3" }
};

const INFO_JUEGOS = {
    drop: {
        titulo: "Lepa Drop",
        desc: "Mueve a Lepa de lado a lado, atrapa comida y piezas buenas, y esquiva bombas y rocas.",
        hint: "Celular: desliza el dedo · PC: flechas ← → o mueve el mouse"
    },
    jump: {
        titulo: "Lepa Jump",
        desc: "Toca para saltar obstáculos del taller (¡soporta doble salto!) y atrapa estrellas doradas.",
        hint: "Celular: toca la pantalla · PC: Espacio, flecha ↑ o clic"
    }
};

let dbRef = null;
let usuario = { id: "", nombre: "Jugador" };
let onToastCb = null;
let unsubRanking = null;
let rankingData = { drop: {}, jump: {} };

let juegoActivo = "drop"; // "drop" | "jump"
let corriendo = false;
let rafId = null;
let ultimoTs = 0;

let canvas = null;
let ctx = null;
const W = 420;
const H = 480;

// Estado compartido de partida
let puntos = 0;
let vidas = 3;
let nivel = 1;
let shakeMs = 0;
let flotantes = [];

// Estado Lepa Drop
let dropLepaX = W / 2;
let dropTargetX = null;
let dropItems = [];
let dropSpawnAcc = 0;

// Estado Lepa Jump
const JUMP_GROUND_Y = H - 72;
let jumpY = JUMP_GROUND_Y;
let jumpVy = 0;
let jumpCount = 0;
let jumpSpeed = 230;
let jumpDistAcc = 0;
let jumpObstaculos = [];
let jumpEstrellas = [];
let jumpObsAcc = 0;
let jumpStarAcc = 0;

// Controles teclado
const keys = { left: false, right: false };
let eventosRegistrados = false;

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function paletaActual() {
    const id = localStorage.getItem("lepa_paleta_caricatura_v2") || "rosita";
    return PALETAS[id] || PALETAS.rosita;
}
// #endregion

// #region 2. DIBUJO DE LEPA Y ESCENARIO EN CANVAS
function dibujarLepaCanvas(cx, cy, radio = 28, feliz = false) {
    const p = paletaActual();
    ctx.save();
    ctx.translate(cx, cy);

    // Sombra suave
    ctx.fillStyle = "rgba(38, 25, 33, 0.14)";
    ctx.beginPath();
    ctx.ellipse(0, radio * 0.95, radio * 0.85, radio * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Branquias laterales
    ctx.fillStyle = p.branquia;
    ctx.strokeStyle = "#3a2630";
    ctx.lineWidth = 2;
    [-1, 1].forEach(side => {
        [-0.35, 0.02, 0.38].forEach(ang => {
            ctx.beginPath();
            ctx.ellipse(side * (radio * 1.04), radio * ang, radio * 0.28, radio * 0.13, side * ang * 0.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        });
    });

    // Cabeza / cuerpo redondeado chibi
    ctx.fillStyle = p.piel;
    ctx.beginPath();
    ctx.ellipse(0, 0, radio, radio * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Chapitas
    ctx.fillStyle = p.mejilla;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.ellipse(-radio * 0.56, radio * 0.2, radio * 0.17, radio * 0.1, 0, 0, Math.PI * 2);
    ctx.ellipse(radio * 0.56, radio * 0.2, radio * 0.17, radio * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Ojos
    if (feliz) {
        ctx.strokeStyle = "#261921";
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        [-1, 1].forEach(side => {
            ctx.beginPath();
            ctx.arc(side * radio * 0.34, -radio * 0.04, radio * 0.14, Math.PI * 1.1, Math.PI * 1.9);
            ctx.stroke();
        });
    } else {
        ctx.fillStyle = "#261921";
        [-1, 1].forEach(side => {
            ctx.beginPath();
            ctx.arc(side * radio * 0.34, -radio * 0.06, radio * 0.16, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(side * radio * 0.34 - 2, -radio * 0.11, radio * 0.06, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#261921";
        });
    }

    // Sonrisa
    ctx.strokeStyle = "#3a2630";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, radio * 0.1, radio * 0.18, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    ctx.restore();
}

function dibujarFondoTaller(pisoY) {
    // Cielo suave estilo papel editorial
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#edf4fb");
    grad.addColorStop(0.8, "#f5f3ec");
    grad.addColorStop(1, "#e7e1d1");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Nubes discretas
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    [
        [75, 68, 28], [100, 62, 22], [295, 92, 30], [326, 86, 22]
    ].forEach(([x, y, r]) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    });

    // Piso del taller
    ctx.fillStyle = "#dfd9c8";
    ctx.fillRect(0, pisoY, W, H - pisoY);
    ctx.fillStyle = "#c8c0ac";
    ctx.fillRect(0, pisoY, W, 3);
}

function agregarFlotante(x, y, texto, color = "#256d47") {
    flotantes.push({ x, y, texto, color, vida: 0.75 });
}

function dibujarFlotantes(dt) {
    ctx.save();
    ctx.font = "700 16px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    for (let i = flotantes.length - 1; i >= 0; i--) {
        const f = flotantes[i];
        f.y -= 42 * dt;
        f.vida -= dt;
        if (f.vida <= 0) {
            flotantes.splice(i, 1);
            continue;
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, f.vida / 0.75));
        ctx.fillStyle = f.color;
        ctx.fillText(f.texto, f.x, f.y);
    }
    ctx.restore();
}
// #endregion

// #region 3. LÓGICA DE JUEGO 1: LEPA DROP (ESTILO POU FOOD DROP)
const DROP_BUENOS = [
    { icon: "🍔", pts: 10 },
    { icon: "🌮", pts: 10 },
    { icon: "🔧", pts: 15 },
    { icon: "🛢️", pts: 15 },
    { icon: "⭐", pts: 25 }
];
const DROP_MALOS = ["💣", "🪨"];

function iniciarDrop() {
    puntos = 0;
    vidas = 3;
    nivel = 1;
    dropLepaX = W / 2;
    dropTargetX = null;
    dropItems = [];
    dropSpawnAcc = 0;
    flotantes = [];
    actualizarHud();
}

function tickDrop(dt) {
    nivel = 1 + Math.floor(puntos / 120);
    const velocidadLepa = 330;

    if (keys.left) {
        dropLepaX -= velocidadLepa * dt;
        dropTargetX = null;
    }
    if (keys.right) {
        dropLepaX += velocidadLepa * dt;
        dropTargetX = null;
    }
    if (dropTargetX !== null) {
        dropLepaX += (dropTargetX - dropLepaX) * Math.min(1, dt * 16);
    }
    dropLepaX = Math.max(34, Math.min(W - 34, dropLepaX));

    // Spawn de objetos
    const intervalo = Math.max(0.38, 0.92 - nivel * 0.06);
    dropSpawnAcc += dt;
    if (dropSpawnAcc >= intervalo) {
        dropSpawnAcc = 0;
        const probMalo = Math.min(0.36, 0.2 + nivel * 0.02);
        const r = Math.random();
        const x = 28 + Math.random() * (W - 56);
        const vy = (155 + nivel * 26) + Math.random() * 65;

        if (vidas < 3 && r < 0.05) {
            dropItems.push({ x, y: -20, vy: vy * 0.9, icon: "❤️", tipo: "vida", pts: 5 });
        } else if (r < probMalo) {
            const icon = DROP_MALOS[Math.floor(Math.random() * DROP_MALOS.length)];
            dropItems.push({ x, y: -20, vy, icon, tipo: "malo", pts: 0 });
        } else {
            const item = DROP_BUENOS[Math.floor(Math.random() * DROP_BUENOS.length)];
            dropItems.push({ x, y: -20, vy, icon: item.icon, tipo: "bueno", pts: item.pts });
        }
    }

    const lepaY = H - 58;
    for (let i = dropItems.length - 1; i >= 0; i--) {
        const it = dropItems[i];
        it.y += it.vy * dt;

        const dx = it.x - dropLepaX;
        const dy = it.y - lepaY;
        const dist = Math.hypot(dx, dy);

        if (dist < 38) {
            dropItems.splice(i, 1);
            if (it.tipo === "malo") {
                vidas--;
                shakeMs = 240;
                agregarFlotante(dropLepaX, lepaY - 30, "-1 ❤️", "#b83227");
                actualizarHud();
                if (vidas <= 0) {
                    terminarPartida();
                    return;
                }
            } else if (it.tipo === "vida") {
                vidas = Math.min(3, vidas + 1);
                puntos += it.pts;
                agregarFlotante(dropLepaX, lepaY - 30, "+1 ❤️", "#256d47");
                actualizarHud();
            } else {
                puntos += it.pts;
                agregarFlotante(dropLepaX, lepaY - 30, `+${it.pts}`, "#256d47");
                actualizarHud();
            }
            continue;
        }

        if (it.y > H + 30) {
            dropItems.splice(i, 1);
        }
    }

    // Dibujar
    dibujarFondoTaller(H - 30);

    ctx.font = "28px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const it of dropItems) {
        ctx.fillText(it.icon, it.x, it.y);
    }

    dibujarLepaCanvas(dropLepaX, lepaY, 28, flotantes.length > 0);
    dibujarFlotantes(dt);
}
// #endregion

// #region 4. LÓGICA DE JUEGO 2: LEPA JUMP (DOBLE SALTO ESTILO POU)
function iniciarJump() {
    puntos = 0;
    vidas = 1;
    nivel = 1;
    jumpY = JUMP_GROUND_Y;
    jumpVy = 0;
    jumpCount = 0;
    jumpSpeed = 235;
    jumpDistAcc = 0;
    jumpObstaculos = [];
    jumpEstrellas = [];
    jumpObsAcc = 0.6;
    jumpStarAcc = 0;
    flotantes = [];
    actualizarHud();
}

function ejecutarSaltoJump() {
    if (!corriendo || juegoActivo !== "jump") return;
    if (jumpCount < 2) {
        jumpVy = jumpCount === 0 ? -520 : -460;
        jumpCount++;
        agregarFlotante(84, jumpY + 18, jumpCount === 2 ? "✨" : "↑", "#0369a1");
    }
}

function tickJump(dt) {
    const lepaX = 84;
    nivel = 1 + Math.floor(puntos / 100);
    jumpSpeed = Math.min(430, 235 + nivel * 18);

    // Puntos por distancia
    jumpDistAcc += dt * 10;
    if (jumpDistAcc >= 1) {
        const inc = Math.floor(jumpDistAcc);
        jumpDistAcc -= inc;
        puntos += inc;
        actualizarHud();
    }

    // Física de salto
    jumpVy += 1320 * dt;
    jumpY += jumpVy * dt;
    if (jumpY >= JUMP_GROUND_Y) {
        jumpY = JUMP_GROUND_Y;
        jumpVy = 0;
        jumpCount = 0;
    }

    // Spawn obstáculos
    const minInterval = Math.max(0.85, 1.55 - nivel * 0.08);
    jumpObsAcc += dt;
    if (jumpObsAcc >= minInterval) {
        jumpObsAcc = -Math.random() * 0.45;
        const tipo = Math.random() < 0.35 ? "alto" : "bajo";
        jumpObstaculos.push({
            x: W + 30,
            y: tipo === "alto" ? JUMP_GROUND_Y - 82 : JUMP_GROUND_Y + 4,
            icon: tipo === "alto" ? "🐝" : (Math.random() < 0.5 ? "🛢️" : "🚧"),
            r: 20
        });
    }

    // Spawn estrellas/premios
    jumpStarAcc += dt;
    if (jumpStarAcc >= 1.15) {
        jumpStarAcc = -Math.random() * 0.5;
        const premio = Math.random() < 0.4 ? { icon: "🌮", pts: 15 } : { icon: "⭐", pts: 10 };
        jumpEstrellas.push({
            x: W + 24,
            y: JUMP_GROUND_Y - (45 + Math.random() * 110),
            icon: premio.icon,
            pts: premio.pts
        });
    }

    // Mover y colisionar estrellas
    for (let i = jumpEstrellas.length - 1; i >= 0; i--) {
        const st = jumpEstrellas[i];
        st.x -= jumpSpeed * dt;
        if (Math.hypot(st.x - lepaX, st.y - jumpY) < 34) {
            puntos += st.pts;
            agregarFlotante(lepaX, jumpY - 30, `+${st.pts}`, "#256d47");
            jumpEstrellas.splice(i, 1);
            actualizarHud();
            continue;
        }
        if (st.x < -30) jumpEstrellas.splice(i, 1);
    }

    // Mover y colisionar obstáculos
    for (let i = jumpObstaculos.length - 1; i >= 0; i--) {
        const ob = jumpObstaculos[i];
        ob.x -= jumpSpeed * dt;
        if (Math.hypot(ob.x - lepaX, ob.y - jumpY) < 30) {
            shakeMs = 260;
            terminarPartida();
            return;
        }
        if (ob.x < -40) jumpObstaculos.splice(i, 1);
    }

    // Dibujar
    dibujarFondoTaller(JUMP_GROUND_Y + 26);

    ctx.font = "26px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const st of jumpEstrellas) {
        ctx.fillText(st.icon, st.x, st.y);
    }
    ctx.font = "30px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
    for (const ob of jumpObstaculos) {
        ctx.fillText(ob.icon, ob.x, ob.y);
    }

    dibujarLepaCanvas(lepaX, jumpY, 26, jumpVy < 0);
    dibujarFlotantes(dt);
}
// #endregion

// #region 5. BUCLE PRINCIPAL, OVERLAY Y RANKING EN TIEMPO REAL
function actualizarHud() {
    const elPts = document.getElementById("juegoPuntos");
    const elVidas = document.getElementById("juegoVidas");
    const elRec = document.getElementById("juegoRecordUser");
    const elBadge = document.getElementById("juegosBestBadge");

    if (elPts) elPts.textContent = puntos;
    if (elVidas) {
        elVidas.textContent = juegoActivo === "drop"
            ? `${"❤️".repeat(Math.max(0, vidas)) || "💔"} · N${nivel}`
            : `Nivel ${nivel}`;
    }

    const miRecord = Number(rankingData[juegoActivo]?.[usuario.id]?.puntos || 0);
    const best = Math.max(miRecord, puntos);
    if (elRec) elRec.textContent = best;
    if (elBadge) elBadge.textContent = `Tu récord (${INFO_JUEGOS[juegoActivo].titulo}): ${best}`;
}

function mostrarOverlay(esGameOver = false) {
    const ov = document.getElementById("juegoOverlay");
    const tit = document.getElementById("juegoOverlayTitulo");
    const desc = document.getElementById("juegoOverlayDesc");
    const sc = document.getElementById("juegoOverlayScore");
    const btn = document.getElementById("btnIniciarJuego");
    const info = INFO_JUEGOS[juegoActivo];

    if (!ov) return;
    ov.classList.remove("oculto");
    tit.textContent = esGameOver ? "¡Fin de la partida!" : info.titulo;
    desc.textContent = info.desc;
    btn.textContent = esGameOver ? "Jugar de nuevo" : "Jugar ahora";

    if (esGameOver) {
        sc.textContent = `Puntaje: ${puntos} pts`;
        sc.classList.remove("oculto");
    } else {
        sc.classList.add("oculto");
    }

    // Pintar portada limpia con Lepa en reposo
    if (ctx) {
        dibujarFondoTaller(juegoActivo === "drop" ? H - 30 : JUMP_GROUND_Y + 26);
        dibujarLepaCanvas(W / 2, H - 72, 34, true);
    }
}

function loopJuego(ahoraTs) {
    if (!corriendo) return;
    const dt = Math.min(0.05, (ahoraTs - ultimoTs) / 1000);
    ultimoTs = ahoraTs;

    ctx.save();
    if (shakeMs > 0) {
        shakeMs -= dt * 1000;
        const mag = 4;
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    if (juegoActivo === "drop") tickDrop(dt);
    else tickJump(dt);

    ctx.restore();

    if (corriendo) {
        rafId = requestAnimationFrame(loopJuego);
    }
}

function iniciarPartida() {
    if (!canvas || !ctx) return;
    detenerJuego();
    document.getElementById("juegoOverlay")?.classList.add("oculto");
    if (juegoActivo === "drop") iniciarDrop();
    else iniciarJump();

    corriendo = true;
    ultimoTs = performance.now();
    rafId = requestAnimationFrame(loopJuego);
}

function terminarPartida() {
    corriendo = false;
    if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }

    const previo = Number(rankingData[juegoActivo]?.[usuario.id]?.puntos || 0);
    if (puntos > previo && dbRef && usuario.id) {
        const hoyStr = new Date().toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
        set(ref(dbRef, `juegos_lepa_ranking/${juegoActivo}/${usuario.id}`), {
            nombre: usuario.nombre,
            puntos,
            fecha: hoyStr,
            ts: Date.now()
        }).then(() => {
            if (typeof onToastCb === "function") {
                onToastCb(`¡Nuevo récord en ${INFO_JUEGOS[juegoActivo].titulo}: ${puntos} pts!`, "ok");
            }
        }).catch(err => console.error("Error guardando récord:", err));
    }

    actualizarHud();
    mostrarOverlay(true);
}

function renderizarRanking() {
    const listaEl = document.getElementById("rankingLista");
    const combEl = document.getElementById("rankingCombinado");
    const titEl = document.getElementById("rankingTitulo");
    if (!listaEl || !combEl) return;

    if (titEl) titEl.textContent = `Ranking · ${INFO_JUEGOS[juegoActivo].titulo}`;

    const mapaJuego = rankingData[juegoActivo] || {};
    const ordenados = Object.entries(mapaJuego)
        .map(([id, val]) => ({ id, nombre: val?.nombre || id, puntos: Number(val?.puntos || 0), fecha: val?.fecha || "" }))
        .filter(x => x.puntos > 0)
        .sort((a, b) => b.puntos - a.puntos);

    const medallas = ["🥇", "🥈", "🥉"];

    if (ordenados.length === 0) {
        listaEl.innerHTML = `<div class="empty-state">Aún nadie juega ${esc(INFO_JUEGOS[juegoActivo].titulo)}. ¡Sé el #1!</div>`;
    } else {
        listaEl.innerHTML = ordenados.map((item, idx) => `
            <div class="ranking-row ${item.id === usuario.id ? "es-yo" : ""}">
                <div class="ranking-row-izq">
                    <span class="ranking-pos">${medallas[idx] || `#${idx + 1}`}</span>
                    <div>
                        <strong>${esc(item.nombre)}</strong>
                        ${item.fecha ? `<span class="kpi-sub-txt">${esc(item.fecha)}</span>` : ""}
                    </div>
                </div>
                <span class="ranking-pts">${item.puntos} pts</span>
            </div>
        `).join("");
    }

    // Ranking combinado (Drop + Jump)
    const totMap = new Map();
    ["drop", "jump"].forEach(j => {
        Object.entries(rankingData[j] || {}).forEach(([id, val]) => {
            const pts = Number(val?.puntos || 0);
            if (!totMap.has(id)) totMap.set(id, { id, nombre: val?.nombre || id, total: 0 });
            totMap.get(id).total += pts;
        });
    });

    const combinados = Array.from(totMap.values())
        .filter(x => x.total > 0)
        .sort((a, b) => b.total - a.total);

    if (combinados.length === 0) {
        combEl.innerHTML = `<div style="font-size:0.78rem; color:var(--texto-secundario);">Sin puntajes acumulados aún.</div>`;
    } else {
        combEl.innerHTML = combinados.map((item, idx) => `
            <div class="ranking-row ${item.id === usuario.id ? "es-yo" : ""}">
                <div class="ranking-row-izq">
                    <span class="ranking-pos">${medallas[idx] || `#${idx + 1}`}</span>
                    <strong>${esc(item.nombre)}</strong>
                </div>
                <span class="ranking-pts">${item.total} pts</span>
            </div>
        `).join("");
    }

    actualizarHud();
}

function seleccionarJuego(tipo) {
    if (!INFO_JUEGOS[tipo]) return;
    detenerJuego();
    juegoActivo = tipo;
    document.querySelectorAll("[data-juego]").forEach(b => b.classList.toggle("activo", b.dataset.juego === tipo));
    const hint = document.getElementById("juegoHint");
    if (hint) hint.textContent = INFO_JUEGOS[tipo].hint;
    renderizarRanking();
    mostrarOverlay(false);
}

function registrarEventosJuego() {
    if (eventosRegistrados) return;
    eventosRegistrados = true;

    canvas = document.getElementById("lepaGameCanvas");
    ctx = canvas ? canvas.getContext("2d") : null;

    document.getElementById("btnIniciarJuego")?.addEventListener("click", iniciarPartida);

    document.getElementById("juegosSelector")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-juego]");
        if (!btn) return;
        seleccionarJuego(btn.dataset.juego);
    });

    const mapClientX = (clientX) => {
        if (!canvas) return W / 2;
        const rect = canvas.getBoundingClientRect();
        return ((clientX - rect.left) / rect.width) * W;
    };

    // Controles táctiles y puntero (celular, tablet y PC)
    canvas?.addEventListener("pointerdown", (e) => {
        if (!corriendo) return;
        e.preventDefault();
        if (juegoActivo === "drop") {
            dropTargetX = mapClientX(e.clientX);
        } else {
            ejecutarSaltoJump();
        }
    });

    canvas?.addEventListener("pointermove", (e) => {
        if (!corriendo || juegoActivo !== "drop") return;
        if (e.pointerType === "mouse" || e.buttons > 0) {
            dropTargetX = mapClientX(e.clientX);
        }
    });

    // Teclado PC
    window.addEventListener("keydown", (e) => {
        if (!corriendo) return;
        if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
            keys.left = true;
            e.preventDefault();
        } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
            keys.right = true;
            e.preventDefault();
        } else if (e.key === " " || e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
            if (juegoActivo === "jump") {
                e.preventDefault();
                ejecutarSaltoJump();
            }
        }
    });

    window.addEventListener("keyup", (e) => {
        if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = false;
        if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = false;
    });
}
// #endregion

// #region 6. API PÚBLICA
export function iniciarModuloJuegos({ db, userId, userName, onToast }) {
    dbRef = db;
    usuario = { id: userId, nombre: userName };
    onToastCb = onToast;
    registrarEventosJuego();

    if (unsubRanking) {
        try { unsubRanking(); } catch { /* noop */ }
    }
    unsubRanking = onValue(ref(dbRef, "juegos_lepa_ranking"), (snap) => {
        const val = snap.val() || {};
        rankingData = {
            drop: val.drop || {},
            jump: val.jump || {}
        };
        renderizarRanking();
    }, (err) => console.error("Error leyendo juegos_lepa_ranking:", err));

    seleccionarJuego(juegoActivo);
}

export function detenerJuego() {
    corriendo = false;
    if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    keys.left = false;
    keys.right = false;
}

export function destruirModuloJuegos() {
    detenerJuego();
    if (unsubRanking) {
        try { unsubRanking(); } catch { /* noop */ }
        unsubRanking = null;
    }
    rankingData = { drop: {}, jump: {} };
}
// #endregion
