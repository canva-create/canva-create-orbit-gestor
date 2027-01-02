import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { fetchClientes } from "@/lib/queries";
import { Input } from "@/components/ui/input";
import {
  compareComSelecionadoPrimeiro,
  extrairNomeBaseCliente,
  getClienteDestino,
  isClienteVencido,
  matchesClienteSearch,
  type ClienteDestino,
} from "@/lib/iptv";
import {
  ClienteSearchResultRow,
  useViewportBalloonLayout,
} from "@/components/cliente-search-result-row";
import { AcrescentarDiasDialog } from "@/components/acrescentar-dias-dialog";
import { cn } from "@/lib/utils";

const MAX_DROPDOWN_RESULTS = 50;

type ScopeFilter = "todos" | "ativos" | "vencidos" | "excluidos";

export function useUniversalClienteSearch(query: string, excluidosProp?: any[]) {
  const qc = useQueryClient();
  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes"],
    queryFn: fetchClientes,
  });

  const excluidosCached = excluidosProp ?? qc.getQueryData<any[]>(["clientes-excluidos"]) ?? [];

  return useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        allClientes: clientes as any[],
        allMatches: [] as Array<{ cliente: any; destino: ClienteDestino }>,
        ativosCount: 0,
        vencidosCount: 0,
        excluidosCount: 0,
      };
    }

    const seen = new Set<string>();
    const combined: any[] = [];
    for (const c of clientes as any[]) {
      if (c?.id && !seen.has(c.id)) {
        seen.add(c.id);
        combined.push(c);
      }
    }
    for (const c of excluidosCached as any[]) {
      if (c?.id && !seen.has(c.id)) {
        seen.add(c.id);
        combined.push(c);
      }
    }

    const matched = combined
      .filter((c) => matchesClienteSearch(c, trimmed))
      .map((cliente) => ({
        cliente,
        destino: getClienteDestino(cliente),
      }));

    let ativosCount = 0;
    let vencidosCount = 0;
    let excluidosCount = 0;

    for (const item of matched) {
      if (item.cliente.deleted_at) excluidosCount++;
      else if (isClienteVencido(item.cliente)) vencidosCount++;
      else ativosCount++;
    }

    matched.sort((a, b) => compareComSelecionadoPrimeiro(a.cliente, b.cliente, null, trimmed));

    return {
      allClientes: clientes as any[],
      allMatches: matched,
      ativosCount,
      vencidosCount,
      excluidosCount,
    };
  }, [clientes, excluidosCached, query]);
}

export function navigateToClienteDestino(
  navigate: ReturnType<typeof useNavigate>,
  cliente: any,
  destino: ClienteDestino
) {
  const baseQuery = extrairNomeBaseCliente(String(cliente?.nome ?? "")).base || cliente?.nome || "";
  if (destino.to === "/vencidos") {
    navigate({
      to: "/vencidos",
      search: {
        q: baseQuery,
        clienteId: cliente.id ?? "",
        tab: destino.subTab ?? "vencidos",
        atraso: "todos",
      } as any,
    });
  } else {
    navigate({
      to: "/clientes",
      search: {
        q: baseQuery,
        clienteId: cliente.id ?? "",
        filtro: destino.filtro ?? "todos",
      } as any,
    });
  }
}

type UniversalClienteSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  currentArea: "clientes" | "vencidos";
  currentSubTab?: "vencidos" | "excluidos";
  excluidos?: any[];
  onSelectLocal?: (cliente: any, destino: ClienteDestino) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
};

export function UniversalClienteSearchInput({
  value,
  onChange,
  currentArea,
  currentSubTab,
  excluidos,
  onSelectLocal,
  placeholder = "Pesquisa universal (Ativos e Vencidos): nome, telefone, MAC, device, app...",
  className,
  inputClassName,
}: UniversalClienteSearchInputProps) {
  const navigate = useNavigate();
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [scope, setScope] = useState<ScopeFilter>("todos");
  const [renovCliente, setRenovCliente] = useState<any | null>(null);

  const { allClientes, allMatches, ativosCount, vencidosCount, excluidosCount } =
    useUniversalClienteSearch(value, excluidos);

  const filteredByScope = useMemo(() => {
    if (scope === "todos") return allMatches;
    if (scope === "excluidos") return allMatches.filter((m) => !!m.cliente.deleted_at);
    if (scope === "vencidos") {
      return allMatches.filter((m) => !m.cliente.deleted_at && isClienteVencido(m.cliente));
    }
    return allMatches.filter((m) => !m.cliente.deleted_at && !isClienteVencido(m.cliente));
  }, [allMatches, scope]);

  const visibleMatches = useMemo(
    () => filteredByScope.slice(0, MAX_DROPDOWN_RESULTS),
    [filteredByScope]
  );

  const isDropdownOpen = open && value.trim().length > 0;
  const layout = useViewportBalloonLayout(containerRef, isDropdownOpen);

  useEffect(() => {
    setActiveIndex(-1);
    setScope("todos");
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (balloonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function handleSelect(cliente: any, destino: ClienteDestino) {
    setOpen(false);
    setActiveIndex(-1);

    const sameRoute = destino.area === currentArea;
    if (sameRoute && onSelectLocal) {
      onSelectLocal(cliente, destino);
      return;
    }
    navigateToClienteDestino(navigate, cliente, destino);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;

    if (e.key === "Escape") {
      if (isDropdownOpen) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }

    if (!isDropdownOpen || visibleMatches.length === 0) {
      if (e.key === "ArrowDown" && value.trim().length > 0) {
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleMatches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleMatches.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && visibleMatches[activeIndex]) {
      e.preventDefault();
      const item = visibleMatches[activeIndex];
      handleSelect(item.cliente, item.destino);
    }
  }

  function isCurrentTabItem(destino: ClienteDestino): boolean {
    if (destino.area !== currentArea) return false;
    if (currentArea === "vencidos" && currentSubTab && destino.subTab) {
      return destino.subTab === currentSubTab;
    }
    return true;
  }

  const balloon =
    isDropdownOpen && layout && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={balloonRef}
            id={listboxId}
            role="region"
            aria-label="Resultados da pesquisa universal"
            style={{
              position: "fixed",
              top: layout.top,
              left: layout.left,
              width: layout.width,
              maxHeight: layout.maxHeight,
            }}
            className="z-50 flex flex-col rounded-2xl border border-primary/25 bg-popover/98 backdrop-blur-xl shadow-2xl overflow-hidden"
          >
            {/* Cabeçalho fixo do balão com filtros rápidos e botão fechar */}
            <div className="px-3.5 py-2.5 text-xs bg-muted/90 border-b border-border/70 flex items-center justify-between gap-2 flex-wrap shrink-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground mr-1">
                  Pesquisa Universal:
                </span>
                <button
                  type="button"
                  onClick={() => setScope("todos")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer border",
                    scope === "todos"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background/70 text-foreground border-border/70 hover:bg-accent"
                  )}
                >
                  Todos ({allMatches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScope("ativos")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer border",
                    scope === "ativos"
                      ? "bg-emerald-600 text-white border-emerald-500"
                      : "bg-background/70 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
                  )}
                >
                  Ativos ({ativosCount})
                </button>
                <button
                  type="button"
                  onClick={() => setScope("vencidos")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer border",
                    scope === "vencidos"
                      ? "bg-red-600 text-white border-red-500"
                      : "bg-background/70 text-red-400 border-red-500/30 hover:bg-red-500/10"
                  )}
                >
                  Vencidos ({vencidosCount})
                </button>
                {excluidosCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setScope("excluidos")}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer border",
                      scope === "excluidos"
                        ? "bg-orange-600 text-white border-orange-500"
                        : "bg-background/70 text-orange-400 border-orange-500/30 hover:bg-orange-500/10"
                    )}
                  >
                    Excluídos ({excluidosCount})
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {filteredByScope.length > MAX_DROPDOWN_RESULTS && (
                  <span className="text-[11px] text-muted-foreground">
                    Mostrando {MAX_DROPDOWN_RESULTS} de {filteredByScope.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/70 hover:bg-accent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label="Fechar resultados da pesquisa"
                >
                  <X className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Fechar</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border/50">
              {visibleMatches.length === 0 ? (
                <div className="px-4 py-8 text-sm text-muted-foreground text-center">
                  Nenhum cliente encontrado nesta categoria.
                </div>
              ) : (
                <ul className="divide-y divide-border/50">
                  {visibleMatches.map(({ cliente: c, destino }, idx) => (
                    <li key={c.id}>
                      <ClienteSearchResultRow
                        cliente={c}
                        destino={destino}
                        allClientes={allClientes}
                        isCurrentTab={isCurrentTabItem(destino)}
                        isHighlighted={activeIndex === idx}
                        onNavigate={() => handleSelect(c, destino)}
                        onRenovar={(cli) => {
                          setOpen(false);
                          setActiveIndex(-1);
                          setRenovCliente(cli);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <search ref={containerRef} className={cn("relative", className)}>
      <label htmlFor={inputId} className="sr-only">
        Pesquisar clientes em Ativos e Vencidos
      </label>
      <Search
        aria-hidden="true"
        className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
      />
      <Input
        id={inputId}
        type="search"
        value={value}
        onFocus={() => {
          if (value.trim().length > 0) setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(e.target.value.trim().length > 0);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
        aria-expanded={isDropdownOpen}
        aria-controls={listboxId}
        aria-autocomplete="list"
        className={cn("pl-9 pr-8 [&::-webkit-search-cancel-button]:hidden", inputClassName)}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            setOpen(false);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full hover:bg-muted text-muted-foreground flex items-center justify-center transition-colors"
          aria-label="Limpar pesquisa"
          title="Limpar pesquisa"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {balloon}
      <AcrescentarDiasDialog
        open={!!renovCliente}
        onOpenChange={(v) => {
          if (!v) setRenovCliente(null);
        }}
        cliente={renovCliente}
      />
    </search>
  );
}

export function UniversalCrossTabEmptyHint({
  query,
  currentArea,
  currentSubTab,
  excluidos,
  onSelectLocal,
}: {
  query: string;
  currentArea: "clientes" | "vencidos";
  currentSubTab?: "vencidos" | "excluidos";
  excluidos?: any[];
  onSelectLocal?: (cliente: any, destino: ClienteDestino) => void;
}) {
  const navigate = useNavigate();
  const { allClientes, allMatches } = useUniversalClienteSearch(query, excluidos);

  const otherTabMatches = useMemo(
    () =>
      allMatches.filter(({ destino }) => {
        if (destino.area !== currentArea) return true;
        if (currentArea === "vencidos" && currentSubTab && destino.subTab) {
          return destino.subTab !== currentSubTab;
        }
        return false;
      }),
    [allMatches, currentArea, currentSubTab]
  );

  if (!query.trim() || otherTabMatches.length === 0) return null;

  return (
    <div className="mt-4 w-full text-left rounded-xl border border-primary/30 bg-primary/5 overflow-hidden">
      <div className="px-4 py-2.5 text-xs font-semibold text-foreground border-b border-primary/20 bg-primary/10">
        Encontrado(s) {otherTabMatches.length} cliente(s) correspondente(s) em outra aba:
      </div>
      <div className="divide-y divide-border/50 max-h-[60vh] overflow-y-auto">
        {otherTabMatches.slice(0, 15).map(({ cliente: c, destino }) => (
          <ClienteSearchResultRow
            key={c.id}
            cliente={c}
            destino={destino}
            allClientes={allClientes}
            onNavigate={() => {
              if (destino.area === currentArea && onSelectLocal) {
                onSelectLocal(c, destino);
              } else {
                navigateToClienteDestino(navigate, c, destino);
              }
            }}
          />
        ))}
      </div>
    </div>
  );
}
