"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIcon,
  BookOpenIcon,
  CommandIcon,
  CpuIcon,
  MenuIcon,
  MessageSquareTextIcon,
  PlusIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
  MoonIcon,
  XIcon,
} from "lucide-react";
import { AgentChat } from "@/app/_components/agent-chat";

type ConnectionState = "checking" | "online" | "offline";
type Theme = "dark" | "light";

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function JarvisWorkspace({ sessionId }: { readonly sessionId?: string }) {
  const pathname = usePathname();
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [agentStatus, setAgentStatus] = useState("idle");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("jarvis-theme");
      const nextTheme: Theme = saved === "light" ? "light" : "dark";
      applyTheme(nextTheme);
      setTheme(nextTheme);
    } catch {
      applyTheme("dark");
    }
  }, []);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    setTheme(nextTheme);
    try {
      window.localStorage.setItem("jarvis-theme", nextTheme);
    } catch {
      // Theme switching remains available when browser storage is disabled.
    }
  };

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const response = await fetch("/eve/v1/health", { cache: "no-store" });
        if (active) setConnection(response.ok ? "online" : "offline");
      } catch {
        if (active) setConnection("offline");
      }
    };
    void checkHealth();
    const timer = window.setInterval(() => void checkHealth(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const updateAgentStatus = useCallback((status: string) => setAgentStatus(status), []);
  const assistantActive = pathname === "/" || pathname === "/s" || pathname.startsWith("/s/");
  const statusLabel = connection === "checking"
    ? "Conectando al runtime"
    : connection === "offline"
      ? "Runtime desconectado"
      : agentStatus === "busy"
        ? "JARVIS está pensando"
        : agentStatus === "resuming"
          ? "Reanudando sesión"
          : "Runtime disponible";

  return (
    <main className={`jarvis-workspace${mobileNavOpen ? " nav-open" : ""}`}>
      {mobileNavOpen ? (
        <button className="workspace-scrim" aria-label="Cerrar navegación" onClick={() => setMobileNavOpen(false)} />
      ) : null}

      <aside className="workspace-sidebar" aria-label="Navegación principal">
        <div className="brand-lockup">
          <a className="brand-home" href="/" aria-label="JARVIS, inicio">
            <span className="brand-symbol"><SparklesIcon size={20} strokeWidth={1.8} /></span>
            <span className="brand-copy"><strong>JARVIS</strong><small>ALUNATEK AI</small></span>
          </a>
          <button className="mobile-close" aria-label="Cerrar navegación" onClick={() => setMobileNavOpen(false)}>
            <XIcon size={17} />
          </button>
        </div>

        <a className="new-chat-button" href="/s" onClick={() => setMobileNavOpen(false)}>
          <PlusIcon size={16} />
          <span>Nueva conversación</span>
          <kbd>⌘ K</kbd>
        </a>

        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="workspace-nav">
          <a className={assistantActive ? "nav-link active" : "nav-link"} href="/s" onClick={() => setMobileNavOpen(false)}>
            <MessageSquareTextIcon size={17} />
            <span>Asistente</span>
            <span className="nav-active-indicator" />
          </a>
        </nav>

        <div className="sidebar-section-label capabilities-label">CAPACIDADES</div>
        <div className="capability-row">
          <span className="capability-icon"><BookOpenIcon size={16} /></span>
          <span><strong>Conocimiento</strong><small>Consulta protegida</small></span>
        </div>
        <div className="capability-row">
          <span className="capability-icon"><ActivityIcon size={16} /></span>
          <span><strong>Estado del sistema</strong><small>Solo lectura</small></span>
        </div>

        <div className="sidebar-spacer" />
        <div className="runtime-card">
          <div className="runtime-card-top">
            <span className={`connection-dot ${connection}`} />
            <span>{connection === "online" ? "RUNTIME EN LÍNEA" : connection === "offline" ? "RUNTIME SIN CONEXIÓN" : "VERIFICANDO RUNTIME"}</span>
          </div>
          <div className="runtime-card-bottom"><CpuIcon size={15} /><span>Eve <b>1.5.0</b></span><span className="runtime-local">LOCAL</span></div>
        </div>
        <div className="sidebar-user">
          <span className="user-avatar">A</span>
          <span className="user-meta"><strong>ALUNATEK</strong><small>Entorno local</small></span>
          <CommandIcon size={15} className="user-menu-icon" />
        </div>
      </aside>

      <section className="workspace-main">
        <header className="workspace-topbar">
          <button className="mobile-menu" aria-label="Abrir navegación" onClick={() => setMobileNavOpen(true)}>
            <MenuIcon size={19} />
          </button>
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>Asistente</strong></div>
          <div className="topbar-right">
            <div className="agent-presence"><span className={`connection-dot ${connection}`} /><span>{statusLabel}</span></div>
            <button
              aria-label={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              aria-pressed={theme === "light"}
              className="theme-toggle"
              onClick={toggleTheme}
              title={theme === "dark" ? "Activar modo claro" : "Activar modo oscuro"}
              type="button"
            >
              {theme === "dark" ? <SunIcon size={15} /> : <MoonIcon size={15} />}
              <span>{theme === "dark" ? "Modo claro" : "Modo oscuro"}</span>
            </button>
            <span className="topbar-divider" />
            <a className="topbar-new-chat" href="/s"><PlusIcon size={15} /><span>Nuevo chat</span></a>
          </div>
        </header>

        <div className="workspace-content">
          <div className="chat-column">
            <AgentChat sessionId={sessionId} onStatusChange={updateAgentStatus} />
          </div>

          <aside className="context-rail" aria-label="Detalles del agente">
            <div className="rail-heading"><span>AGENTE</span><span className="rail-live"><span className={`connection-dot ${connection}`} />{connection === "online" ? "ACTIVO" : connection === "offline" ? "OFFLINE" : "..."}</span></div>
            <div className="agent-profile">
              <div className="profile-avatar"><SparklesIcon size={21} /></div>
              <div><h2>JARVIS</h2><p>Asistente personal</p></div>
            </div>
            <p className="rail-description">Una interfaz para conversar con el agente y las capacidades habilitadas en este entorno.</p>

            <div className="rail-divider" />
            <div className="rail-heading"><span>MODELO</span><span className="model-provider">GOOGLE</span></div>
            <div className="model-card">
              <span className="model-spark"><SparklesIcon size={16} /></span>
              <span><strong>Gemini 3.8 Flash</strong><small>Modelo conversacional</small></span>
            </div>

            <div className="rail-divider" />
            <div className="rail-heading"><span>HERRAMIENTAS</span><span className="tool-count">02</span></div>
            <div className="tool-list-item"><span className="tool-status-icon"><BookOpenIcon size={14} /></span><span><strong>knowledge.search</strong><small>Solo lectura · Gateway</small></span></div>
            <div className="tool-list-item"><span className="tool-status-icon"><ActivityIcon size={14} /></span><span><strong>system.status.read</strong><small>Solo lectura · Gateway</small></span></div>
            <div className="security-note"><ShieldCheckIcon size={15} /><span>Las solicitudes pasan por autorización y aislamiento de tenant.</span></div>

            <div className="rail-footer"><span className={`connection-dot ${connection}`} />{connection === "online" ? "Conectado al runtime local" : connection === "offline" ? "Comprueba Eve en localhost" : "Comprobando conexión"}</div>
          </aside>
        </div>
      </section>
    </main>
  );
}
