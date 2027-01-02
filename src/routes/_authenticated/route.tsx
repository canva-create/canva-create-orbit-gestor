import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { RefreshCw, Menu, AlertTriangle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { NotificacaoDevedoresDialog } from "@/components/notificacao-devedores-dialog";
import { EnviosMassaDialog } from "@/components/envios-massa-dialog";
import { ExportarClientesDialog } from "@/components/exportar-clientes-dialog";
import { fetchClientes, fetchHistorico } from "@/lib/queries";
import { diasParaVencer } from "@/lib/iptv";

import { LicenseGate } from "@/components/license-gate";
import { APP_TAGLINE } from "@/lib/app-version";
import { registrarLogAcesso } from "@/lib/audit";
import { garantirBackupAutomatico } from "@/lib/backup";
import { sincronizarGoogle, statusGoogle } from "@/lib/google-backup.functions";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: Layout,
});

function Layout() {
  const [email, setEmail] = useState<string | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const navigate = useNavigate();
  const [manualDevedoresOpen, setManualDevedoresOpen] = useState(false);

  const { data: clientesHeader = [] } = useQuery({
    queryKey: ["clientes"],
    queryFn: fetchClientes,
    enabled: !checkingAuth,
  });
  const { data: historicoHeader = [] } = useQuery({
    queryKey: ["historico"],
    queryFn: fetchHistorico,
    enabled: !checkingAuth,
  });

  const { data: devedoresCount = 0 } = useQuery({
    queryKey: ["clientes-devedores-count"],
    queryFn: async () => {
      // 1. Clientes ativos devendo
      const { data: cData } = await supabase
        .from("clientes")
        .select("id, data_vencimento, status")
        .eq("status_pagamento", "devendo")
        .is("deleted_at", null)
        .neq("status", "cancelado")
        .neq("status", "suspenso")
        .neq("status", "vencido");
      const clientesAtivos = (cData ?? []).filter((c: any) => {
        const d = diasParaVencer(c.data_vencimento);
        return d === null || d >= 0;
      });

      // 2. Ativações de aplicativos devendo
      let ativsCount = 0;
      try {
        const { data: ativs } = await supabase
          .from("ativacoes_apps")
          .select("id, observacao");
        ativsCount = (ativs ?? []).filter((a: any) =>
          (a as any).status_pagamento === "devendo" || String(a.observacao || "").includes("[DEVENDO]")
        ).length;
      } catch {}

      // 3. Revendedores devendo
      let revsCount = 0;
      try {
        const { data: revs } = await supabase
          .from("revendedores")
          .select("id")
          .eq("status_pagamento", "devendo");
        revsCount = (revs ?? []).length;
      } catch {}

      return clientesAtivos.length + ativsCount + revsCount;
    },
    refetchInterval: 60_000,
  });

  useEffect(() => {
    let mounted = true;

    // Checagem inicial de sessão no cliente
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      if (!data?.session) {
        navigate({ to: "/auth" });
      } else {
        const uEmail = data.session.user?.email ?? null;
        const uId = data.session.user?.id;
        setEmail(uEmail);
        setCheckingAuth(false);
        if (uEmail && uId) {
          registrarLogAcesso(uEmail, uId);
        }
      }
    });

    // Escutar alterações de autenticação
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "SIGNED_OUT") {
        navigate({ to: "/auth" });
      } else if (session?.user?.email && session?.user?.id) {
        setEmail(session.user.email);
        setCheckingAuth(false);
        registrarLogAcesso(session.user.email, session.user.id);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  // Backup automático diário às 23:59 — se o sistema estiver fechado no horário,
  // o backup pendente é gerado na próxima abertura.
  useEffect(() => {
    let rodando = false;
    const checar = async () => {
      if (rodando) return;
      rodando = true;
      try {
        const novo = await garantirBackupAutomatico();
        if (novo) {
          try {
            const g = await statusGoogle();
            if (g?.ativo) await sincronizarGoogle({ data: { backupId: novo.id } });
          } catch {
            /* Falha no envio ao Google não afeta o backup salvo no banco */
          }
        }
      } catch {
        /* silencioso: não bloqueia o uso do sistema */
      } finally {
        rodando = false;
      }
    };
    checar();
    const id = setInterval(checar, 30 * 60_000); // Checa a cada 30 minutos em vez de a cada 1 minuto
    return () => clearInterval(id);
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen grid place-items-center bg-background text-muted-foreground text-sm">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-4 w-4 animate-spin text-primary" />
          <span>Verificando autenticação…</span>
        </div>
      </div>
    );
  }

  return (
    <LicenseGate>
    <SidebarProvider defaultOpen={false}>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-30 min-h-14 h-auto py-2 flex items-center justify-between border-b border-border/50 px-3 sm:px-4 bg-card/80 backdrop-blur-md">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <SidebarTrigger
                className="h-9 w-9 text-foreground hover:bg-accent/80 border border-border/50 rounded-lg shrink-0 flex items-center justify-center cursor-pointer shadow-xs"
                title="Menu de Navegação"
              >
                <Menu className="h-5 w-5" />
                <span className="sr-only">Menu de Navegação</span>
              </SidebarTrigger>
              <div className="leading-tight min-w-0 truncate">
                <div className="text-xl sm:text-2xl font-black uppercase tracking-wider text-foreground truncate">RODOLFO TV</div>
                <div className="text-[11px] text-muted-foreground hidden md:block font-medium">{APP_TAGLINE}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 flex-wrap justify-end">
              <EnviosMassaDialog clientes={clientesHeader as any[]} />
              <ExportarClientesDialog clientes={clientesHeader as any[]} historico={historicoHeader as any[]} />
              {devedoresCount > 0 && (
                <button
                  type="button"
                  onClick={() => setManualDevedoresOpen(true)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 text-xs font-semibold transition-all cursor-pointer shadow-xs animate-in fade-in"
                  title="Ver Notificação de Clientes Devedores"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400 animate-pulse" />
                  <span>
                    {devedoresCount} {devedoresCount === 1 ? "Devedor" : "Devedores"}
                  </span>
                </button>
              )}
              <span className="text-xs text-muted-foreground hidden sm:inline">{email}</span>
              <button onClick={signOut} className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-accent font-medium transition-colors cursor-pointer">
                Sair
              </button>
            </div>
          </header>
          <main className="flex-1 overflow-auto pb-20 md:pb-6">
            <Outlet />
          </main>
          <MobileBottomNav />
        </div>
      </div>
      <NotificacaoDevedoresDialog manualOpen={manualDevedoresOpen} onManualOpenChange={setManualDevedoresOpen} />
    </SidebarProvider>
    </LicenseGate>
  );
}