import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import { APP_BRAND, APP_NAME, APP_SYSTEM, APP_TAGLINE, reportHeaderLines } from "@/lib/app-version";
import { currencyBRL, formatDateBR } from "@/lib/iptv";

const FRASE_RODOLFO_TV =
  "Rodolfo TV • Conectando você ao melhor do entretenimento com máxima estabilidade!";

function formatEmissaoBR(date: Date): string {
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type PagamentoRow = {
  dia: number;
  faturamento: number;
  comissao: number;
  fixoDia?: number;
  totalDia?: number;
  descricao: string;
  futuro?: boolean;
};

export type PagamentoResumo = {
  funcionario: string;
  cargo: string;
  dataAdmissao?: string | null;
  baseCalculoLabel?: string;
  mesNome?: string;
  ano?: number;
  periodo: string;
  diasNoMes: number;
  diasDecorridos: number;
  salarioFixo: number;
  salarioFixoDiario?: number;
  salarioFixoProporcional: number;
  somaComissoes: number;
  mediaComissaoDia: number;
  totalRecebido: number;
  salarioFixoMaisComissoes: number;
};

const COLS = [
  "Dia",
  "Base do dia",
  "Comissão do dia",
  "Diária do salário fixo",
  "Total do dia",
  "Resumo detalhado",
];

function getFixoDiario(res: PagamentoResumo): number {
  if (res.salarioFixoDiario !== undefined) return res.salarioFixoDiario;
  return res.diasNoMes > 0 ? res.salarioFixo / res.diasNoMes : 0;
}

function getPeriodoCompleto(res: PagamentoResumo): string {
  if (res.mesNome && res.ano) return `${res.mesNome} de ${res.ano}`;
  return res.periodo;
}

function rowValues(r: PagamentoRow, fixoDiarioFallback: number) {
  const fixoDia = r.futuro ? 0 : r.fixoDia ?? fixoDiarioFallback;
  const totalDia = r.futuro ? 0 : r.totalDia ?? r.comissao + fixoDia;
  return [
    String(r.dia).padStart(2, "0"),
    currencyBRL(r.faturamento),
    currencyBRL(r.comissao),
    r.futuro ? "—" : currencyBRL(fixoDia),
    r.futuro ? "—" : currencyBRL(totalDia),
    r.descricao,
  ];
}

function resumoLines(res: PagamentoResumo) {
  const fixoDiario = getFixoDiario(res);
  const periodoCompleto = getPeriodoCompleto(res);
  return [
    `Funcionário: ${res.funcionario}${res.cargo ? ` (${res.cargo})` : ""}`,
    `Mês de referência: ${periodoCompleto} — Total de ${res.diasNoMes} dias no mês (${res.diasDecorridos} de ${res.diasNoMes} dias apurados)`,
    `Regime: ${res.baseCalculoLabel || "5% sobre o faturamento"}`,
    `Salário fixo mensal (${res.diasNoMes} dias): ${currencyBRL(res.salarioFixo)} | Diária do salário fixo: ${currencyBRL(fixoDiario)} por dia`,
    `Salário fixo proporcional (${res.diasDecorridos} de ${res.diasNoMes} dias): ${currencyBRL(res.salarioFixoProporcional)}`,
    `Soma das comissões arrecadadas (${res.diasDecorridos} dias): ${currencyBRL(res.somaComissoes)}`,
    `Média de comissões por dia: ${currencyBRL(res.mediaComissaoDia)}`,
    `Total recebido até o dia (Salário fixo proporcional + Comissões): ${currencyBRL(res.totalRecebido)}`,
    `Salário fixo integral + Comissões até o momento: ${currencyBRL(res.salarioFixoMaisComissoes)}`,
  ];
}

/**
 * Dispara o download de um Blob no navegador mantendo o elemento <a> e a ObjectURL
 * ativos tempo suficiente para o navegador iniciar a leitura do arquivo.
 */
function download(blob: Blob, filename: string) {
  if (!blob || blob.size === 0) {
    throw new Error("O arquivo gerado está vazio.");
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) a.parentNode.removeChild(a);
    URL.revokeObjectURL(url);
  }, 4000);
}

function sanitizeSlug(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

export function baseName(res: PagamentoResumo) {
  const func = sanitizeSlug(res.funcionario, "funcionario");
  const per = sanitizeSlug(res.periodo, "periodo");
  return `contracheque-${func}-${per}`;
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string) {
  try {
    if ("letterSpacing" in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = value;
    }
  } catch {
    // Ignora caso o navegador não suporte letterSpacing no contexto 2D.
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tl: number,
  tr = tl,
  br = tl,
  bl = tl,
) {
  const maxR = Math.max(0, Math.min(w / 2, h / 2));
  const rtl = Math.min(tl, maxR);
  const rtr = Math.min(tr, maxR);
  const rbr = Math.min(br, maxR);
  const rbl = Math.min(bl, maxR);
  ctx.beginPath();
  ctx.moveTo(x + rtl, y);
  ctx.lineTo(x + w - rtr, y);
  if (rtr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rtr);
  ctx.lineTo(x + w, y + h - rbr);
  if (rbr > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rbr, y + h);
  ctx.lineTo(x + rbl, y + h);
  if (rbl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rbl);
  ctx.lineTo(x, y + rtl);
  if (rtl > 0) ctx.quadraticCurveTo(x, y, x + rtl, y);
  ctx.closePath();
}

function dataURLToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  if (!header || !base64) {
    throw new Error("Não foi possível converter a imagem gerada para download.");
  }
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

/**
 * Renderiza o Contracheque / Demonstrativo de Pagamento sobre Valores a Receber
 * com cabeçalho institucional completo em texto destacado (sem logo), mês e total
 * de dias discriminados e grade diária com comissão + total diário em 1 página A4/PNG.
 */
export function renderContrachequeCanvas(
  rows: PagamentoRow[],
  res: PagamentoResumo,
): HTMLCanvasElement {
  const width = 800;
  const padX = 28;
  const cardW = width - padX * 2; // 744px
  const scale = 2;

  const fixoDiario = getFixoDiario(res);
  const periodoCompleto = getPeriodoCompleto(res);

  const headerH = 186;
  const badgeH = 40;
  const identBoxH = 72;
  const resumoBoxH = 246;
  const half = Math.ceil(rows.length / 2);
  const rowH = 21;
  const diarioHeaderH = 26;
  const diarioFooterH = 34;
  const diarioBoxH = diarioHeaderH + half * rowH + diarioFooterH + 8;
  const footerH = 104;

  const totalHeight =
    headerH +
    12 +
    badgeH +
    14 +
    14 +
    identBoxH +
    14 +
    14 +
    resumoBoxH +
    14 +
    14 +
    diarioBoxH +
    16 +
    footerH;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Contexto gráfico 2D indisponível neste navegador.");
  }
  ctx.scale(scale, scale);

  // Fundo geral claro
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, width, totalHeight);

  // --- 1. CABEÇALHO DA EMPRESA (SEM LOGO, TEXTO AMPLIADO E INFORMAÇÕES COMPLETAS) ---
  const grad = ctx.createLinearGradient(0, 0, 0, headerH);
  grad.addColorStop(0, "#080e1a");
  grad.addColorStop(0.55, "#0f172a");
  grad.addColorStop(1, "#162035");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, headerH);

  const centerX = width / 2;

  ctx.save();
  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(56, 189, 248, 0.45)";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 30px -apple-system, BlinkMacSystemFont, 'Montserrat', 'Segoe UI', Roboto, sans-serif";
  setLetterSpacing(ctx, "5px");
  ctx.fillText(APP_BRAND, centerX, 42);
  setLetterSpacing(ctx, "0px");
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`Empresa: ${APP_NAME}  •  ${APP_TAGLINE}`, centerX, 66);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 11.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`Plataforma ${APP_BRAND} — Departamento Financeiro e Recursos Humanos`, centerX, 85);

  // Linha divisória sutil ciano no cabeçalho
  ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(centerX - 180, 99);
  ctx.lineTo(centerX + 180, 99);
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "900 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  setLetterSpacing(ctx, "2px");
  ctx.fillText("CONTRACHEQUE", centerX, 125);
  setLetterSpacing(ctx, "0px");

  ctx.fillStyle = "#f0f9ff";
  ctx.font = "700 14.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("Demonstrativo de Pagamento sobre Valores a Receber", centerX, 148);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`Emitido em ${formatEmissaoBR(new Date())}  •  Conferência de valores fixos e comissões`, centerX, 169);

  let curY = headerH + 12;

  // --- 2. FAIXA DE MÊS DE REFERÊNCIA E TOTAL DE DIAS ---
  ctx.fillStyle = "#e0f2fe";
  ctx.strokeStyle = "#7dd3fc";
  ctx.lineWidth = 1;
  roundedRectPath(ctx, padX, curY, cardW, badgeH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#0c4a6e";
  ctx.font = "700 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Mês de Referência: ${periodoCompleto}   •   Total de dias do mês: ${res.diasNoMes} dias   •   Apurados: ${res.diasDecorridos} de ${res.diasNoMes} dias`,
    centerX,
    curY + 25,
  );
  curY += badgeH + 14;

  const drawSectionLabel = (title: string) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    setLetterSpacing(ctx, "0.8px");
    ctx.fillText(title.toUpperCase(), padX + 2, curY + 4);
    setLetterSpacing(ctx, "0px");
    curY += 14;
  };

  const drawCardBox = (h: number) => {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    roundedRectPath(ctx, padX, curY, cardW, h, 10);
    ctx.fill();
    ctx.stroke();
  };

  // --- 3. IDENTIFICAÇÃO DO COLABORADOR ---
  drawSectionLabel("Identificação do Colaborador");
  drawCardBox(identBoxH);

  const midX = padX + cardW / 2;
  ctx.strokeStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.moveTo(padX + 14, curY + identBoxH / 2);
  ctx.lineTo(padX + cardW - 14, curY + identBoxH / 2);
  ctx.moveTo(midX, curY + 10);
  ctx.lineTo(midX, curY + identBoxH - 10);
  ctx.stroke();

  const drawIdentField = (x: number, yPos: number, label: string, val: string, maxW: number) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(label, x, yPos);
    const labelW = ctx.measureText(label).width + 8;
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(fitText(ctx, val, maxW - labelW), x + labelW, yPos);
  };

  drawIdentField(padX + 16, curY + 23, "Colaborador:", res.funcionario, cardW / 2 - 28);
  drawIdentField(midX + 16, curY + 23, "Cargo:", res.cargo || "—", cardW / 2 - 28);
  drawIdentField(
    padX + 16,
    curY + 57,
    "Regime:",
    res.baseCalculoLabel || "5% sobre o faturamento",
    cardW / 2 - 28,
  );
  drawIdentField(
    midX + 16,
    curY + 57,
    "Admissão:",
    res.dataAdmissao ? formatDateBR(res.dataAdmissao) : "—",
    cardW / 2 - 28,
  );
  curY += identBoxH + 14;

  // --- 4. RESUMO DE VALORES A RECEBER (CONTRACHEQUE) ---
  drawSectionLabel("Resumo de Valores a Receber no Período");
  drawCardBox(resumoBoxH);

  const ledgerRows: { label: string; value: string; color?: string }[] = [
    {
      label: `Salário fixo mensal cadastrado (mês de ${res.diasNoMes} dias)`,
      value: currencyBRL(res.salarioFixo),
    },
    {
      label: `Diária referente ao salário fixo (${currencyBRL(res.salarioFixo)} ÷ ${res.diasNoMes} dias)`,
      value: `${currencyBRL(fixoDiario)} por dia`,
    },
    {
      label: `Salário fixo proporcional (${res.diasDecorridos} de ${res.diasNoMes} dias)`,
      value: currencyBRL(res.salarioFixoProporcional),
    },
    {
      label: `Soma das comissões arrecadadas (${res.diasDecorridos} dias apurados)`,
      value: currencyBRL(res.somaComissoes),
      color: "#15803d",
    },
    {
      label: `Média de comissões por dia (Soma ÷ ${res.diasDecorridos} dias)`,
      value: currencyBRL(res.mediaComissaoDia),
    },
  ];

  const ledgerH = 30;
  ledgerRows.forEach((lr, idx) => {
    const ry = curY + 10 + idx * ledgerH;
    if (idx > 0) {
      ctx.strokeStyle = "#f1f5f9";
      ctx.beginPath();
      ctx.moveTo(padX + 14, ry);
      ctx.lineTo(padX + cardW - 14, ry);
      ctx.stroke();
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#475569";
    ctx.font = "500 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(lr.label, padX + 16, ry + 19);

    ctx.textAlign = "right";
    ctx.fillStyle = lr.color || "#0f172a";
    ctx.font = "700 12.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(lr.value, padX + cardW - 16, ry + 19);
  });

  // Dois cartões de total no final do resumo financeiro
  const boxesY = curY + 10 + ledgerRows.length * ledgerH + 14;
  const boxGap = 12;
  const halfBoxW = (cardW - 32 - boxGap) / 2;
  const totalBoxH = 58;

  // Caixa 1: Total Recebido até o dia (Fixo proporcional + Comissões)
  ctx.fillStyle = "#eff6ff";
  ctx.strokeStyle = "#93c5fd";
  ctx.lineWidth = 1;
  roundedRectPath(ctx, padX + 16, boxesY, halfBoxW, totalBoxH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#1d4ed8";
  ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("TOTAL RECEBIDO ATÉ O DIA (FIXO PROPORCIONAL + COMISSÕES)", padX + 26, boxesY + 18);
  ctx.fillStyle = "#1e3a8a";
  ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.totalRecebido), padX + 26, boxesY + 44);

  // Caixa 2: Salário Fixo Integral + Comissões
  const rightBoxX = padX + 16 + halfBoxW + boxGap;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#6ee7b7";
  roundedRectPath(ctx, rightBoxX, boxesY, halfBoxW, totalBoxH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#047857";
  ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("SALÁRIO FIXO INTEGRAL + COMISSÕES ATÉ O MOMENTO", rightBoxX + 10, boxesY + 18);
  ctx.fillStyle = "#065f46";
  ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.salarioFixoMaisComissoes), rightBoxX + 10, boxesY + 44);

  curY += resumoBoxH + 14;

  // --- 5. DEMONSTRATIVO DIÁRIO RESUMIDO (COMISSÃO + DIÁRIA DO FIXO = TOTAL DO DIA) ---
  drawSectionLabel(`Demonstrativo Diário (${periodoCompleto} • ${res.diasNoMes} dias no mês)`);
  drawCardBox(diarioBoxH);

  ctx.fillStyle = "#f1f5f9";
  roundedRectPath(ctx, padX + 1, curY + 1, cardW - 2, diarioHeaderH, 9, 9, 0, 0);
  ctx.fill();

  const drawSubHead = (startX: number, colW: number) => {
    ctx.fillStyle = "#334155";
    ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("DIA", startX + 12, curY + 17);
    ctx.textAlign = "right";
    ctx.fillText("BASE", startX + colW * 0.42, curY + 17);
    ctx.fillText("COMISSÃO", startX + colW * 0.70, curY + 17);
    ctx.fillText("TOTAL DIA", startX + colW - 12, curY + 17);
  };

  const colPaneW = cardW / 2;
  drawSubHead(padX, colPaneW);
  drawSubHead(padX + colPaneW, colPaneW);

  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(padX + colPaneW, curY + 4);
  ctx.lineTo(padX + colPaneW, curY + diarioBoxH - diarioFooterH);
  ctx.stroke();

  const drawDailyCell = (r: PagamentoRow | undefined, startX: number, yRow: number, colW: number) => {
    if (!r) return;
    const isFuture = !!r.futuro;
    const textY = yRow + 14;
    const totalDia = r.totalDia ?? r.comissao + fixoDiario;

    ctx.textAlign = "left";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#0f172a";
    ctx.font = "600 10.5px Consolas, Monaco, monospace";
    ctx.fillText(String(r.dia).padStart(2, "0"), startX + 12, textY);

    ctx.textAlign = "right";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#475569";
    ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.faturamento), startX + colW * 0.42, textY);

    ctx.fillStyle = isFuture ? "#94a3b8" : r.comissao > 0 ? "#15803d" : "#64748b";
    ctx.font = r.comissao > 0 && !isFuture
      ? "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.comissao), startX + colW * 0.70, textY);

    ctx.fillStyle = isFuture ? "#94a3b8" : "#0f172a";
    ctx.font = isFuture
      ? "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(totalDia), startX + colW - 12, textY);
  };

  for (let i = 0; i < half; i++) {
    const yRow = curY + diarioHeaderH + 4 + i * rowH;
    if (i % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(padX + 2, yRow, cardW - 4, rowH);
    }
    drawDailyCell(rows[i], padX, yRow, colPaneW);
    drawDailyCell(rows[i + half], padX + colPaneW, yRow, colPaneW);
  }

  ctx.strokeStyle = "#e2e8f0";
  ctx.beginPath();
  ctx.moveTo(padX + colPaneW, curY + 4);
  ctx.lineTo(padX + colPaneW, curY + diarioBoxH - diarioFooterH);
  ctx.stroke();

  // Rodapé interno da tabela
  const footTableY = curY + diarioBoxH - diarioFooterH;
  ctx.fillStyle = "#f1f5f9";
  roundedRectPath(ctx, padX + 1, footTableY, cardW - 2, diarioFooterH - 1, 0, 0, 9, 9);
  ctx.fill();

  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(padX + 1, footTableY);
  ctx.lineTo(padX + cardW - 1, footTableY);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `APURADO: ${res.diasDecorridos} DE ${res.diasNoMes} DIAS (Total Dia = Comissão + Diária Fixo ${currencyBRL(fixoDiario)})`,
    padX + 14,
    footTableY + 21,
  );

  ctx.textAlign = "right";
  ctx.fillStyle = "#15803d";
  ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Comissões: ${currencyBRL(res.somaComissoes)}   •   Total a Receber: ${currencyBRL(res.totalRecebido)}`,
    padX + cardW - 14,
    footTableY + 21,
  );

  curY += diarioBoxH + 16;

  // --- 6. ASSINATURA & RODAPÉ PADRÃO RODOLFO TV ---
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(width - padX, curY);
  ctx.stroke();
  ctx.restore();

  curY += 22;
  ctx.textAlign = "center";
  ctx.fillStyle = "#475569";
  ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    "Recebi os valores discriminados neste demonstrativo.   Data: ____/____/______   Assinatura: _________________________",
    centerX,
    curY,
  );

  curY += 24;
  ctx.fillStyle = "#334155";
  ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(FRASE_RODOLFO_TV, centerX, curY);

  curY += 17;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Demonstrativo gerado automaticamente pela ${APP_BRAND} (${APP_SYSTEM}). Documento para conferência interna sem valor fiscal.`,
    centerX,
    curY,
  );

  return canvas;
}

/* ------------------------------- TXT -------------------------------- */
export function exportTXT(rows: PagamentoRow[], res: PagamentoResumo) {
  const fixoDiario = getFixoDiario(res);
  const lines = [
    ...reportHeaderLines("CONTRACHEQUE — DEMONSTRATIVO DE PAGAMENTO SOBRE VALORES A RECEBER"),
    "",
    ...resumoLines(res),
    "",
    COLS.join(" | "),
    "-".repeat(110),
    ...rows.map((r) => rowValues(r, fixoDiario).join(" | ")),
  ];
  download(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }), `${baseName(res)}.txt`);
}

/* ------------------------------ EXCEL ------------------------------- */
export function exportXLSX(rows: PagamentoRow[], res: PagamentoResumo) {
  const fixoDiario = getFixoDiario(res);
  const aoa: any[][] = [
    ...reportHeaderLines("CONTRACHEQUE — DEMONSTRATIVO DE PAGAMENTO SOBRE VALORES A RECEBER").map((l) => [l]),
    [],
    ...resumoLines(res).map((l) => [l]),
    [],
    COLS,
    ...rows.map((r) => rowValues(r, fixoDiario)),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 90 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Contracheque");
  const buffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  download(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${baseName(res)}.xlsx`,
  );
}

/* ------------------------------- PDF -------------------------------- */
export function exportPDF(rows: PagamentoRow[], res: PagamentoResumo) {
  const canvas = renderContrachequeCanvas(rows, res);
  const imgData = canvas.toDataURL("image/png");
  if (!imgData || imgData === "data:,") {
    throw new Error("Não foi possível gerar a imagem do contracheque para PDF.");
  }
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  const maxW = pageW - 18;
  const maxH = pageH - 16;
  const ratio = canvas.width / canvas.height;
  let targetW = maxW;
  let targetH = targetW / ratio;

  if (targetH > maxH) {
    targetH = maxH;
    targetW = targetH * ratio;
  }

  const targetX = (pageW - targetW) / 2;
  const targetY = (pageH - targetH) / 2;
  pdf.addImage(imgData, "PNG", targetX, targetY, targetW, targetH, undefined, "FAST");
  download(pdf.output("blob"), `${baseName(res)}.pdf`);
}

/* ------------------------------- PNG -------------------------------- */
export async function exportPNG(rows: PagamentoRow[], res: PagamentoResumo): Promise<void> {
  const canvas = renderContrachequeCanvas(rows, res);
  const filename = `${baseName(res)}.png`;
  const dataUrl = canvas.toDataURL("image/png");
  if (dataUrl && dataUrl !== "data:,") {
    download(dataURLToBlob(dataUrl), filename);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.size === 0) {
        reject(new Error("Não foi possível gerar a imagem PNG do contracheque."));
        return;
      }
      try {
        download(blob, filename);
        resolve();
      } catch (err) {
        reject(err);
      }
    }, "image/png");
  });
}

/* ------------------------------ DOCX -------------------------------- */
export async function exportDOCX(rows: PagamentoRow[], res: PagamentoResumo) {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, AlignmentType } =
    await import("docx");
  const fixoDiario = getFixoDiario(res);
  const header = reportHeaderLines("CONTRACHEQUE — DEMONSTRATIVO DE PAGAMENTO SOBRE VALORES A RECEBER");
  const border = { style: BorderStyle.SINGLE, size: 1, color: "CCCCCC" };
  const borders = { top: border, bottom: border, left: border, right: border };
  const widths = [700, 1500, 1500, 1600, 1500, 3640];
  const total = widths.reduce((a, b) => a + b, 0);

  const cell = (text: string, i: number, bold = false, fill?: string) =>
    new TableCell({
      borders,
      width: { size: widths[i], type: WidthType.DXA },
      shading: fill ? { fill, type: ShadingType.CLEAR } : undefined,
      margins: { top: 60, bottom: 60, left: 80, right: 80 },
      children: [new Paragraph({ children: [new TextRun({ text, bold, size: 16 })] })],
    });

  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial", size: 20 } } } },
    sections: [
      {
        properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 900, right: 800, bottom: 900, left: 800 } } },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[0], bold: true, size: 32 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[1], bold: true, size: 24 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[2], size: 18 })] }),
          new Paragraph({ children: [new TextRun({ text: "CONTRACHEQUE — DEMONSTRATIVO DE PAGAMENTO SOBRE VALORES A RECEBER", bold: true, size: 22, color: "2563EB" })], spacing: { before: 200, after: 160 } }),
          ...resumoLines(res).map((l) => new Paragraph({ children: [new TextRun({ text: l, size: 18 })] })),
          new Paragraph({ children: [new TextRun("")] }),
          new Table({
            width: { size: total, type: WidthType.DXA },
            columnWidths: widths,
            rows: [
              new TableRow({ children: COLS.map((c, i) => cell(c, i, true, "D5E8F0")) }),
              ...rows.map((r) => new TableRow({ children: rowValues(r, fixoDiario).map((v, i) => cell(v, i)) })),
            ],
          }),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  download(blob, `${baseName(res)}.docx`);
}
