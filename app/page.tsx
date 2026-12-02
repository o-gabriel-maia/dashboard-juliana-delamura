"use client";

import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  Fragment,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  PieChart,
  Pie,
  Cell,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  LayoutDashboard,
  CalendarDays,
  ClipboardList,
  FileSpreadsheet,
  Tag,
  Megaphone,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import GruposSection from "./GruposSection";

type DailyPoint = {
  date: string;
  spend: number;
  conversations: number;
  costPerConversation: number | null;
  impressions: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  conversationRate: number | null;
  landingPageViews: number;
  loadRate: number | null;
  pageConversionRate: number | null;
};

type PieSlice = { label: string; value: number; color?: string };

type Metrics = {
  spend: number;
  conversations: number;
  costPerConversation: number | null;
  firstReplies: number;
  replyRate: number | null;
  impressions: number;
  reach: number | null;
  frequency: number | null;
  cpm: number | null;
  linkClicks: number;
  cpcLink: number | null;
  ctrLink: number | null;
  conversationRate: number | null;
  landingPageViews: number;
  pageClicks: number;
  pageConversions: number;
  loadRate: number | null;
  pageConversionRate: number | null;
  video3SecViews: number;
  hookRate: number | null;
  videoP25: number;
  videoP50: number;
  videoP75: number;
  videoP100: number;
};

type Row = Metrics & {
  id: string;
  campaignId: string;
  name: string;
  parent?: string;
  // Número da live (ex.: LS205_Q), nas abas de Live Secreta.
  live?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  status?: string;
};

type DateRange = { since: string; until: string };

type DashboardData = {
  updatedAt: string;
  range: DateRange;
  previousRange: DateRange;
  totals: Metrics;
  previousTotals: Metrics;
  previousByCampaign: Record<string, Metrics>;
  // Totais, período anterior e série diária de cada live (chave = número da live).
  byLive?: Record<string, Row>;
  // Todas as lives de cada aba, da mais recente para a mais antiga.
  liveTags?: Record<string, string[]>;
  previousByLive?: Record<string, Metrics>;
  dailyByLive?: Record<string, DailyPoint[]>;
  // `campaigns` traz uma linha por produto (a aba); `realCampaigns`, as campanhas
  // de verdade dentro de cada produto.
  levels: { campaigns: Row[]; realCampaigns?: Row[]; adsets: Row[]; ads: Row[] };
  dailyChart: DailyPoint[];
  dailyByCampaign: Record<string, DailyPoint[]>;
  stores?: Record<string, { totals: Metrics; previousTotals: Metrics }>;
  resultBreakdowns?: Record<
    string,
    {
      age: PieSlice[];
      gender: PieSlice[];
      placement: PieSlice[];
    }
  >;
};

const RESUMO_PANEL = "resumo";
type SortKey = keyof Omit<
  Row,
  "id" | "campaignId" | "parent" | "live" | "previewUrl" | "thumbnailUrl" | "imageUrl"
>;

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function formatBRL(value: number | null) {
  if (value === null || isNaN(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatNumber(value: number | null) {
  if (value === null || isNaN(value)) return "—";
  return value.toLocaleString("pt-BR");
}

function formatRate(value: number | null) {
  if (value === null || isNaN(value)) return "—";
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function formatDecimal(value: number | null) {
  if (value === null || isNaN(value)) return "—";
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatChartDate(iso: string) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function formatFullDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatAxisBRL(value: number) {
  return `R$ ${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

// Datas sempre no fuso de Brasília, pra bater com o dia do Gerenciador.
function toDateStr(d: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(d);
}

function lastDays(days: number): DateRange {
  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  return { since: toDateStr(since), until: toDateStr(new Date()) };
}

const DEFAULT_PRESET = "7dias";
// Período padrão de cada aba (as que não estão aqui usam o DEFAULT_PRESET). Vale até a
// pessoa escolher um período no filtro: daí em diante a escolha dela segue em todas as abas.
const TAB_DEFAULT_PRESET: Record<string, string> = { li35: "30dias", li36: "30dias", le02: "30dias" };

const DATE_PRESETS: {
  key: string;
  label: string;
  range: () => DateRange | null;
}[] = [
  { key: "hoje", label: "Hoje", range: () => lastDays(1) },
  {
    key: "ontem",
    label: "Ontem",
    range: () => {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return { since: toDateStr(d), until: toDateStr(d) };
    },
  },
  { key: "7dias", label: "Últimos 7 dias", range: () => lastDays(7) },
  { key: "14dias", label: "Últimos 14 dias", range: () => lastDays(14) },
  { key: "30dias", label: "Últimos 30 dias", range: () => lastDays(30) },
  {
    key: "mes",
    label: "Este mês",
    range: () => {
      const today = toDateStr(new Date());
      return { since: `${today.slice(0, 8)}01`, until: today };
    },
  },
  {
    key: "mesPassado",
    label: "Mês passado",
    range: () => {
      const [y, m] = toDateStr(new Date()).split("-").map(Number);
      const first = new Date(Date.UTC(y, m - 2, 1));
      const last = new Date(Date.UTC(y, m - 1, 0));
      return {
        since: first.toISOString().slice(0, 10),
        until: last.toISOString().slice(0, 10),
      };
    },
  },
  { key: "90dias", label: "Últimos 90 dias", range: () => lastDays(90) },
  { key: "personalizado", label: "Personalizado", range: () => null },
];

type FilterState = { preset: string; customSince: string; customUntil: string };

function resolveFilter(filter: FilterState): DateRange | null {
  if (filter.preset === "personalizado") {
    if (filter.customSince && filter.customUntil && filter.customSince <= filter.customUntil) {
      return { since: filter.customSince, until: filter.customUntil };
    }
    return null;
  }
  return DATE_PRESETS.find((p) => p.key === filter.preset)?.range() ?? null;
}

function DateRangeFilter({
  applied,
  onApply,
  loading,
}: {
  applied: FilterState;
  onApply: (filter: FilterState) => void;
  loading?: boolean;
}) {
  const [draft, setDraft] = useState<FilterState>(applied);
  // Quando o período aplicado muda por fora (ex.: a aba LI36 abre em 30 dias), o seletor acompanha.
  const [seenApplied, setSeenApplied] = useState<FilterState>(applied);
  if (seenApplied !== applied) {
    setSeenApplied(applied);
    setDraft(applied);
  }
  const invalidCustom = draft.preset === "personalizado" && resolveFilter(draft) === null;

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <span className="text-xs font-semibold text-gray-500">Período</span>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative">
          <select
            value={draft.preset}
            onChange={(e) => setDraft({ ...draft, preset: e.target.value })}
            className="appearance-none rounded-lg border border-gray-300 bg-white py-2.5 pl-4 pr-10 text-sm font-medium text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <ChevronDown
            size={16}
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
        </div>
        <button
          onClick={() => onApply(draft)}
          disabled={loading || invalidCustom}
          className="flex items-center gap-2 rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          )}
          Aplicar filtros
        </button>
      </div>
      {draft.preset === "personalizado" && (
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <div className="flex flex-col gap-0.5">
            <label className="text-[11px] text-gray-400">Data inicial</label>
            <input
              type="date"
              value={draft.customSince}
              onChange={(e) => setDraft({ ...draft, customSince: e.target.value })}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm text-gray-700 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-0.5">
            <label className="text-[11px] text-gray-400">Data final</label>
            <input
              type="date"
              value={draft.customUntil}
              onChange={(e) => setDraft({ ...draft, customUntil: e.target.value })}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm text-gray-700 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}

// Filtro pelo número da live (abas de Live Secreta): vale na hora, sem "Aplicar filtros".
function LiveFilter({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (live: string) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <span className="text-xs font-semibold text-gray-500">Live</span>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="appearance-none rounded-lg border border-gray-300 bg-white py-2.5 pl-4 pr-10 text-sm font-medium text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="">Todas as lives</option>
          {options.map((live) => (
            <option key={live} value={live}>
              {live}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
        />
      </div>
    </div>
  );
}

// Tira do nome os prefixos que se repetem em todas as campanhas.
function shortName(fullName: string) {
  return fullName.replace(/\s{2,}/g, " ").trim();
}

type NavIcon = ComponentType<{ size?: number; strokeWidth?: number }>;

// Logos de marca não existem no lucide-react, então são SVGs próprios.
// Cada aba é um produto, com seu "resultado" (o campo `conversations` dos dados
// guarda esse resultado: leads ou compras) e seus textos.
type Kind = "lsq" | "lsd" | "promo" | "li35" | "li36" | "le02" | "webinario";

const KINDS: Record<
  Kind,
  {
    tab: string;
    icon: NavIcon;
    result: string;
    cost: string;
    unit: string;
    // Artigo do resultado nas frases ("os leads", "as compras").
    article: string;
    description: string;
  }
> = {
  lsq: {
    tab: "Captação LS Quarta",
    icon: CalendarDays,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads para as Lives Secretas de quarta (campanhas com código LS…_Q): formulário nativo e página de inscrição, no Meta Ads.",
  },
  lsd: {
    tab: "Captação LS Domingo",
    icon: CalendarDays,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads para as Lives Secretas de domingo (campanhas com código LS…_D): formulário nativo e página de inscrição, no Meta Ads.",
  },
  promo: {
    tab: "Promo Diária",
    icon: Tag,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads para o grupo de Promoções Diárias da Black Friday: campanhas do Meta Ads (formulário nativo e página).",
  },
  li35: {
    tab: "Lançamento LI35",
    icon: Megaphone,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads do LI35: primeiro as campanhas do Meta Ads, depois as do Google Ads.",
  },
  li36: {
    tab: "Lançamento LI36",
    icon: Megaphone,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads do LI36: primeiro as campanhas do Meta Ads, depois as do Google Ads.",
  },
  le02: {
    tab: "Captação LE02",
    icon: Megaphone,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads do LE02 (evento em espanhol): campanhas do Meta Ads por país. O Google Ads não roda neste evento e fica zerado.",
  },
  webinario: {
    tab: "Captação LS Webinário",
    icon: CalendarDays,
    result: "Leads",
    cost: "Custo por Lead",
    unit: "leads",
    article: "os",
    description:
      "Captação de leads para o webinário da Live Secreta: campanha do Meta Ads com página de inscrição (ls.applive.com.br).",
  },
};
// Abas de captação com planilha de leads, pesquisa e Google Ads: a edição do
// lançamento diz qual planilha e quais campanhas do Google entram.
const EDITIONS: Partial<Record<Kind, { id: string; label: string }>> = {
  li35: { id: "li35", label: "LI35" },
  li36: { id: "li36", label: "LI36" },
  le02: { id: "le02", label: "LE02" },
};
// Todas as abas são de captação: os resumos somam os leads delas.
const LEAD_KIND: Kind = "lsq";
const isLeadKind = (kind: Kind) => kind in KINDS;

// O servidor manda uma linha por produto, com o nome da aba.
function kindOf(name: string): Kind {
  if (name === KINDS.lsd.tab) return "lsd";
  if (name === KINDS.promo.tab) return "promo";
  if (name === KINDS.li35.tab) return "li35";
  if (name === KINDS.li36.tab) return "li36";
  if (name === KINDS.le02.tab) return "le02";
  if (name === KINDS.webinario.tab) return "webinario";
  return "lsq";
}

// O dashboard tem um perfil só; o menu não mostra grupo nem resumo de loja.
const STORES = ["Juliana Delamura"] as const;
type Store = (typeof STORES)[number];
const MULTI_STORE = (STORES as readonly string[]).length > 1;
const KIND_ORDER: Kind[] = ["lsq", "lsd", "webinario", "promo", "li35", "li36", "le02"];
const STORE_COLORS: Record<Store, string> = {
  "Juliana Delamura": "#2563eb",
};
// Cor fixa de cada produto nas roscas e na tabela do Resumo Geral.
const KIND_COLORS: Record<Kind, string> = {
  lsq: "#2563eb",
  lsd: "#0891b2",
  promo: "#f59e0b",
  li35: "#7c3aed",
  li36: "#db2777",
  le02: "#ea580c",
  webinario: "#10b981",
};
const storePanel = (store: Store) => `loja:${store}`;

function storeOf(fullName: string): Store {
  void fullName;
  return "Juliana Delamura";
}

// Nome da campanha fora do menu, onde as lojas aparecem misturadas.
function campaignLabel(fullName: string) {
  const tab = KINDS[kindOf(fullName)].tab;
  return MULTI_STORE ? `${storeOf(fullName)} · ${tab}` : tab;
}

// Totais dos resumos com os leads das campanhas de captação.
function withMessages(totals: Metrics, leadRows: Metrics[]): Metrics {
  const conversations = leadRows.reduce((sum, m) => sum + m.conversations, 0);
  const spend = leadRows.reduce((sum, m) => sum + m.spend, 0);
  const pageClicks = leadRows.reduce((sum, m) => sum + m.pageClicks, 0);
  const pageConversions = leadRows.reduce((sum, m) => sum + m.pageConversions, 0);
  const landingPageViews = leadRows.reduce((sum, m) => sum + m.landingPageViews, 0);
  return {
    ...totals,
    conversations,
    costPerConversation: conversations > 0 ? spend / conversations : null,
    pageClicks,
    pageConversions,
    loadRate: pageClicks > 0 ? (landingPageViews / pageClicks) * 100 : null,
    pageConversionRate: landingPageViews > 0 ? (pageConversions / landingPageViews) * 100 : null,
  };
}

function sliceByStore(rows: Row[], value: (r: Row) => number): PieSlice[] {
  if (!MULTI_STORE) {
    return rows
      .map((r) => ({
        label: KINDS[kindOf(r.name)].tab,
        color: KIND_COLORS[kindOf(r.name)],
        value: value(r),
      }))
      .filter((slice) => slice.value > 0);
  }
  return STORES.map((store) => ({
    label: store,
    color: STORE_COLORS[store],
    value: rows.filter((r) => storeOf(r.name) === store).reduce((sum, r) => sum + value(r), 0),
  })).filter((slice) => slice.value > 0);
}

// Destaca em azul o custo por resultado mais barato (melhor) com mais
// intensidade, e o mais caro quase sem cor.
function heatColor(value: number | null, values: number[]) {
  if (value === null || values.length === 0) return "transparent";
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return "rgba(37,99,235,0.14)";
  const t = 1 - (value - min) / (max - min);
  const alpha = 0.06 + t * 0.26;
  return `rgba(37,99,235,${alpha.toFixed(3)})`;
}

// Explicações em linguagem simples, pra quem não é da área de tráfego.
const METRIC_HELP: Record<string, string> = {
  "Valor Investido": "Quanto foi gasto em anúncios no período.",
  Leads:
    "Cadastros feitos por pessoas que vieram dos anúncios, contados pela Meta (a mesma coluna Resultados do Gerenciador de Anúncios).",
  "Custo por Lead": "Valor investido dividido pelo número de leads. Quanto menor, melhor.",
  Resultados:
    "O objetivo de cada campanha: leads, ou seja, cadastros feitos por quem viu os anúncios.",
  "Custo por Resultado":
    "Valor investido dividido pelo resultado da campanha. Só dá para comparar campanhas do mesmo tipo.",
  Alcance: "Quantas pessoas diferentes viram os anúncios pelo menos uma vez.",
  Impressões:
    "Quantas vezes os anúncios apareceram na tela. A mesma pessoa pode ver mais de uma vez.",
  Frequência: "Em média, quantas vezes cada pessoa viu os anúncios (impressões ÷ alcance).",
  CPM: "Custo para os anúncios aparecerem mil vezes. Mostra se a mídia está cara ou barata.",
  "CTR (link)": "De cada 100 vezes que o anúncio apareceu, quantas viraram clique no link.",
  CTR: "De cada 100 vezes que o anúncio apareceu, quantas viraram clique no link.",
  "Taxa de Carregamento":
    "De cada 100 cliques no link, quantos esperaram a página abrir (visualizações da página ÷ cliques). Taxa baixa costuma indicar página lenta.",
  "Taxa de Conversão da Página":
    "De cada 100 pessoas que abriram a página, quantas viraram lead ou compra (resultados ÷ visualizações da página).",
  "Hook Rate":
    "De cada 100 vezes que o anúncio apareceu, quantas viraram uma reprodução de pelo menos 3 segundos do vídeo. Mostra se o início do vídeo prende a atenção. Só vale para vídeo; imagem fica zerada.",
  "Visualizações 25%":
    "Quantas reproduções do vídeo chegaram a pelo menos 25% da duração. Só vale para vídeo; imagem fica zerada.",
  "Visualizações 50%":
    "Quantas reproduções do vídeo chegaram a pelo menos 50% da duração. Só vale para vídeo; imagem fica zerada.",
  "Visualizações 75%":
    "Quantas reproduções do vídeo chegaram a pelo menos 75% da duração. Só vale para vídeo; imagem fica zerada.",
  "Visualizações 100%":
    "Quantas reproduções do vídeo foram assistidas até o fim. Só vale para vídeo; imagem fica zerada.",
  "Investimento (Meta + Google)":
    "Soma do valor investido nas campanhas do lançamento (LI35, LI36 ou LE02) no Meta Ads e no Google Ads no período.",
  "Leads Totais (planilha)":
    "Inscrições da aba de leads da planilha no período, com os filtros escolhidos (todas as origens, não só tráfego pago).",
  "Respostas da pesquisa":
    "Pessoas que responderam à pesquisa no período, pela data em que responderam, com os filtros escolhidos.",
  "Taxa de resposta":
    "De cada 100 leads da planilha, quantos responderam à pesquisa (respostas ÷ leads, no mesmo período e com os mesmos filtros).",
  "Leads TS":
    "Inscrições da planilha em que a pessoa respondeu que já tem a Silhouette (TS = Tem Silhouette), vindas de tráfego pago.",
  "Leads NTS":
    "Inscrições da planilha em que a pessoa respondeu que ainda não tem a Silhouette (NTS = Não Tem Silhouette), vindas de tráfego pago.",
  "Leads TS Orgânico":
    "Inscrições da planilha de quem já tem a Silhouette (TS) que não vieram de tráfego pago: sem UTM de pago, e-mail, WhatsApp ou orgânico. Não entram no custo por lead.",
  "Leads NTS Orgânico":
    "Inscrições da planilha de quem ainda não tem a Silhouette (NTS) que não vieram de tráfego pago: sem UTM de pago, e-mail, WhatsApp ou orgânico. Não entram no custo por lead.",
  "Custo por Lead TS":
    "Investimento (Meta + Google) dividido pelos leads TS da planilha vindos de tráfego pago. Quanto menor, melhor.",
  "Custo por Lead (TS + NTS)":
    "Investimento (Meta + Google) dividido por todos os leads da planilha vindos de tráfego pago, com ou sem Silhouette.",
  "% de Leads TS":
    "De cada 100 leads de tráfego pago na planilha, quantos já têm a Silhouette (TS).",
  Cliques: "Cliques no link ou no botão do anúncio.",
  CPC: "Custo médio de cada clique no link.",
  Status: "Se a campanha, o conjunto ou o anúncio está rodando ou pausado.",
};

// "?" ao lado do nome da métrica; a explicação abre ao passar o mouse ou tocar.
// O balão ocupa a largura do card (o pai precisa ser `relative`), pra não vazar da tela.
function InfoTip({ label }: { label: string }) {
  const help = METRIC_HELP[label];
  if (!help) return null;
  return (
    <span className="group/tip ml-1 inline-block align-middle">
      <button
        type="button"
        aria-label={`O que é ${label}?`}
        className="flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-gray-300 text-[9px] font-bold leading-none text-gray-400 hover:border-gray-500 hover:text-gray-600 focus:border-blue-500 focus:text-blue-600 focus:outline-none"
      >
        ?
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute inset-x-2 top-9 z-20 hidden rounded-lg bg-gray-900 px-3 py-2 text-left text-xs font-normal leading-snug tracking-normal text-white shadow-lg group-focus-within/tip:block group-hover/tip:block"
      >
        {help}
      </span>
    </span>
  );
}

// Versão do "?" para cabeçalho de tabela. A tabela rola dentro de uma caixa que
// cortaria um balão comum, então este é posicionado na tela (fixed) a partir do botão.
function HeaderTip({ label }: { label: string }) {
  const help = METRIC_HELP[label];
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pos !== null;

  // A posição é calculada na hora de abrir; se a página ou a tabela rolar, o balão
  // ficaria solto no lugar antigo, então ele fecha.
  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [open]);

  if (!help) return null;

  const WIDTH = 224;
  const show = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - WIDTH / 2),
      window.innerWidth - WIDTH - 8,
    );
    setPos({ left, top: rect.bottom + 6 });
  };

  return (
    <>
      <button
        type="button"
        aria-label={`O que é ${label}?`}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={(e) => show(e.currentTarget)}
        onMouseLeave={() => setPos(null)}
        onFocus={(e) => show(e.currentTarget)}
        onBlur={() => setPos(null)}
        className="ml-1 inline-flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-gray-300 align-middle text-[9px] font-bold leading-none text-gray-400 hover:border-gray-500 hover:text-gray-600 focus:border-blue-500 focus:text-blue-600 focus:outline-none"
      >
        ?
      </button>
      {pos && (
        <span
          role="tooltip"
          style={{ left: pos.left, top: pos.top, width: WIDTH }}
          className="pointer-events-none fixed z-50 rounded-lg bg-gray-900 px-3 py-2 text-left text-xs font-normal leading-snug tracking-normal whitespace-normal text-white shadow-lg"
        >
          {help}
        </span>
      )}
    </>
  );
}

function useIsNarrow() {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

// "up": subir é bom (verde). "down": subir é ruim (custo). "neutral": sem juízo.
type Trend = "up" | "down" | "neutral";

function Kpi({
  label,
  value,
  current,
  previous,
  previousLabel,
  trend,
  className = "",
}: {
  label: string;
  value: string;
  current: number | null;
  previous: number | null;
  previousLabel: string;
  trend: Trend;
  className?: string;
}) {
  const comparable = current !== null && previous !== null && previous > 0;
  const change = comparable ? ((current - previous) / previous) * 100 : null;
  const rounded = change === null ? null : Math.round(change * 100) / 100;

  let tone = "text-gray-500";
  if (rounded !== null && rounded !== 0 && trend !== "neutral") {
    const improved = trend === "up" ? rounded > 0 : rounded < 0;
    tone = improved ? "text-emerald-600" : "text-red-600";
  }

  return (
    <div
      className={`relative rounded-xl border border-gray-200 bg-white p-4 text-center shadow-sm ${className}`}
    >
      <div className="mb-1.5 text-xs tracking-wide text-gray-500">
        {label}
        <InfoTip label={label} />
      </div>
      <div className="font-sans text-lg font-extrabold text-gray-900 sm:text-xl">{value}</div>
      <div
        className={`mt-1 text-xs font-semibold ${tone}`}
        title={`Período anterior: ${previousLabel}`}
      >
        {rounded === null ? (
          <span className="font-normal text-gray-400">sem comparação</span>
        ) : (
          <>
            {rounded > 0 ? "▲" : rounded < 0 ? "▼" : "="}{" "}
            {Math.abs(rounded).toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
            %
          </>
        )}
      </div>
    </div>
  );
}

// Variação percentual contra o período anterior; null quando não há base.
function changeOf(current: number | null, previous: number | null | undefined) {
  if (current === null || previous === null || previous === undefined || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

// "subiu 12,34%", "caiu 5,00%" ou "ficou estável" (variação menor que 1%).
function describeChange(change: number, plural = false) {
  if (Math.abs(change) < 1) return plural ? "ficaram estáveis" : "ficou estável";
  const verb = change > 0 ? (plural ? "subiram" : "subiu") : plural ? "caíram" : "caiu";
  return `${verb} ${formatRate(Math.abs(change))}`;
}

// Anotações automáticas sobre como as métricas dos cards se relacionam, em
// linguagem simples. `mixed` marca os resumos (geral e de loja), onde o valor
// investido inclui campanhas que não geram o resultado do card.
function buildNotes(
  kind: Kind,
  totals: Metrics,
  previous: Metrics | undefined,
  labels?: { result?: string; cost?: string },
) {
  if (!previous) return [];
  const notes: string[] = [];
  const result = (labels?.result ?? KINDS[kind].result).toLocaleLowerCase("pt-BR");
  const article = KINDS[kind].article;
  const cost = (labels?.cost ?? KINDS[kind].cost).toLocaleLowerCase("pt-BR");

  const spend = changeOf(totals.spend, previous.spend);
  const results = changeOf(totals.conversations, previous.conversations);
  const costChange = changeOf(totals.costPerConversation, previous.costPerConversation);
  if (spend !== null && results !== null && costChange !== null) {
    const verdict =
      Math.abs(costChange) < 1
        ? "O dinheiro rendeu praticamente o mesmo que no período anterior."
        : costChange < 0
          ? "Cada real investido rendeu mais do que no período anterior."
          : "Cada real investido rendeu menos do que no período anterior.";
    notes.push(
      `O investimento ${describeChange(spend)} e ${article} ${result} ${describeChange(results, true)}; por isso o ${cost} ${describeChange(costChange)}. ${verdict}`,
    );
  }

  const cpm = changeOf(totals.cpm, previous.cpm);
  const impressions = changeOf(totals.impressions, previous.impressions);
  const reach = changeOf(totals.reach, previous.reach);
  if (cpm !== null && impressions !== null && reach !== null) {
    if (cpm >= 1 && impressions <= -1) {
      notes.push(
        `O CPM ${describeChange(cpm)}: ficou mais caro aparecer para o público. Com isso o mesmo dinheiro comprou menos exposição: as impressões ${describeChange(impressions, true)} e o alcance ${describeChange(reach)}.`,
      );
    } else if (cpm <= -1 && impressions >= 1) {
      notes.push(
        `O CPM ${describeChange(cpm)}: ficou mais barato aparecer para o público. Com isso o mesmo dinheiro comprou mais exposição: as impressões ${describeChange(impressions, true)} e o alcance ${describeChange(reach)}.`,
      );
    } else {
      notes.push(
        `O CPM ${describeChange(cpm)}, as impressões ${describeChange(impressions, true)} e o alcance ${describeChange(reach)}. Impressões e alcance acompanham o valor investido e o preço da mídia (CPM).`,
      );
    }
  }

  const ctr = changeOf(totals.ctrLink, previous.ctrLink);
  if (ctr !== null && (totals.ctrLink ?? 0) > 0) {
    if (ctr >= 1) {
      notes.push(
        `O CTR ${describeChange(ctr)}: de quem viu os anúncios, uma parte maior clicou. Anúncio que chama mais atenção ajuda a segurar o ${cost}, mesmo quando a mídia fica mais cara.`,
      );
    } else if (ctr <= -1) {
      notes.push(
        `O CTR ${describeChange(ctr)}: de quem viu os anúncios, uma parte menor clicou. Quando isso acontece o ${cost} tende a subir, e costuma ser sinal de que vale renovar os criativos.`,
      );
    } else {
      notes.push("O CTR ficou estável: os anúncios seguem chamando a mesma atenção de antes.");
    }
  }

  if (totals.frequency !== null && totals.frequency >= 3) {
    notes.push(
      `Cada pessoa viu os anúncios em média ${formatDecimal(totals.frequency)} vezes no período. Acima de 3, o público começa a cansar dos mesmos anúncios, o que costuma derrubar o CTR.`,
    );
  }
  return notes;
}

function KpiGrid({
  totals,
  previous,
  previousRange,
  kind,
  showPageRates = true,
  resultLabel,
  costLabel,
}: {
  kind: Kind;
  // Nome do resultado e do custo quando os números não são os da Meta (leads TS da planilha).
  resultLabel?: string;
  costLabel?: string;
  // O Resumo Geral mistura campanhas com e sem página: sem as taxas da página.
  showPageRates?: boolean;
  totals: Metrics;
  previous: Metrics | undefined;
  previousRange: DateRange;
}) {
  type Card = {
    label: string;
    trend: Trend;
    get: (m: Metrics) => number | null;
    format: (v: number | null) => string;
  };
  const cards: Card[] = [
    {
      label: "Valor Investido",
      trend: "up",
      get: (m) => m.spend,
      format: formatBRL,
    },
    {
      label: resultLabel ?? KINDS[kind].result,
      trend: "up",
      get: (m) => m.conversations,
      format: formatNumber,
    },
    {
      label: costLabel ?? KINDS[kind].cost,
      trend: "down",
      get: (m) => m.costPerConversation,
      format: formatBRL,
    },
    {
      label: "Alcance",
      trend: "up",
      get: (m) => m.reach,
      format: formatNumber,
    },
    {
      label: "Impressões",
      trend: "up",
      get: (m) => m.impressions,
      format: formatNumber,
    },
    { label: "CPM", trend: "down", get: (m) => m.cpm, format: formatBRL },
    {
      label: "CTR (link)",
      trend: "up",
      get: (m) => m.ctrLink,
      format: formatRate,
    },
  ];
  if (showPageRates) {
    cards.push(
      { label: "Taxa de Carregamento", trend: "up", get: (m) => m.loadRate, format: formatRate },
      {
        label: "Taxa de Conversão da Página",
        trend: "up",
        get: (m) => m.pageConversionRate,
        format: formatRate,
      },
    );
  }
  const notes = buildNotes(kind, totals, previous, { result: resultLabel, cost: costLabel });
  const top: Card[] = cards.slice(0, 3);
  const render = (card: Card, index: number, list: Card[]) => {
    const current = card.get(totals);
    const prev = previous ? card.get(previous) : null;
    return (
      <Kpi
        key={card.label}
        label={card.label}
        value={card.format(current)}
        current={current}
        previous={prev}
        previousLabel={card.format(prev)}
        trend={card.trend}
        // No celular a linha com número ímpar de cards vira 1 card largo + pares lado a lado.
        className={
          list.length % 2 === 1 && index === 0
            ? "col-span-2 sm:col-span-1"
            : ""
        }
      />
    );
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {top.map(render)}
      </div>
      <div
        className={`grid grid-cols-2 gap-3 ${(cards.length - 3) % 3 === 0 ? "md:grid-cols-3" : "md:grid-cols-4"}`}
      >
        {cards.slice(3).map(render)}
      </div>
      <p className="text-xs text-gray-500">
        Variação em relação ao período anterior ({formatFullDate(previousRange.since)} a{" "}
        {formatFullDate(previousRange.until)}).
      </p>
      {notes.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-gray-900">
            Anotações
            <span className="font-normal text-gray-400">
              {" "}
              (como esses números se relacionam, comparando com o período anterior)
            </span>
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[13.5px] leading-relaxed text-gray-700">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status?: string }) {
  if (!status) return <span className="text-gray-400">—</span>;
  const isActive = status === "Ativo";
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
        isActive ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-500"
      }`}
    >
      {status}
    </span>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  valueFormatter: (value: number, name?: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-gray-900">{label ? formatChartDate(label) : ""}</div>
      {payload.map((item) => (
        <div key={item.name} className="flex items-center gap-1.5 text-gray-500">
          <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
          {item.name}:{" "}
          <span className="font-semibold text-gray-900">
            {valueFormatter(item.value ?? 0, item.name)}
          </span>
        </div>
      ))}
    </div>
  );
}

const AXIS_TICK = { fill: "#6b7280", fontSize: 11 };
const AXIS_LINE = { stroke: "#d1d5db" };

function ChartNote({ note }: { note?: string }) {
  if (!note) return null;
  return <span className="font-normal text-gray-400"> {note}</span>;
}

function InvestimentoConversasChart({
  data,
  kind,
  note,
  resultLabel,
  costLabel,
}: {
  data: DailyPoint[];
  kind: Kind;
  note?: string;
  // Nomes do resultado e do custo quando os números são os leads TS da planilha.
  resultLabel?: string;
  costLabel?: string;
}) {
  const countName = resultLabel ?? KINDS[kind].result;
  const costName = costLabel ?? KINDS[kind].cost;
  // No celular os eixos Y somem pra sobrar largura pro gráfico; os valores ficam no toque.
  const narrow = useIsNarrow();
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-sm font-semibold text-gray-900">
        Investimento, {countName} e {costName} por Dia
        <ChartNote note={note} />
      </h3>
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#e5e7eb" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatChartDate}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis
            yAxisId="money"
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            tickFormatter={formatAxisBRL}
            width={72}
            hide={narrow}
          />
          <YAxis
            yAxisId="count"
            orientation="right"
            allowDecimals={false}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            tickFormatter={(v: number) => formatNumber(v)}
            width={48}
            hide={narrow}
          />
          <YAxis yAxisId="cost" orientation="right" width={0} domain={[0, "auto"]} hide />
          <Tooltip
            content={
              <ChartTooltip
                valueFormatter={(v, name) => (name === countName ? formatNumber(v) : formatBRL(v))}
              />
            }
          />
          <Legend wrapperStyle={{ fontSize: 12, color: "#6b7280" }} />
          <Bar
            yAxisId="money"
            dataKey="spend"
            name="Valor Investido"
            fill="#2563eb"
            radius={[4, 4, 0, 0]}
            maxBarSize={18}
          />
          <Bar
            yAxisId="count"
            dataKey="conversations"
            name={countName}
            fill="#f59e0b"
            radius={[4, 4, 0, 0]}
            maxBarSize={18}
          />
          <Line
            yAxisId="cost"
            type="monotone"
            dataKey="costPerConversation"
            name={costName}
            stroke="#7c3aed"
            strokeWidth={2}
            dot={{ r: 3, fill: "#7c3aed", stroke: "#ffffff", strokeWidth: 2 }}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// Ordem fixa das séries na legenda e no tooltip. Sem tipo (Resumo Geral) ficam
// só as métricas de mídia, sem as duas séries de resultado.
type MetricLine = {
  key: keyof DailyPoint;
  name: string;
  color: string;
  axis: "money" | "percent" | "count";
  format: (v: number) => string;
};

function metricLines(): MetricLine[] {
  return [
    {
      key: "cpm",
      name: "CPM",
      color: "#2563eb",
      axis: "money",
      format: formatBRL,
    },
    {
      key: "cpcLink",
      name: "CPC",
      color: "#f59e0b",
      axis: "money",
      format: formatBRL,
    },
    {
      key: "ctrLink",
      name: "CTR",
      color: "#059669",
      axis: "percent",
      format: formatRate,
    },
  ];
}

function MetricasChart({ data, note }: { data: DailyPoint[]; note?: string }) {
  const narrow = useIsNarrow();
  const lines = metricLines();
  const order = new Map(lines.map((l, i) => [l.name, i]));
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-sm font-semibold text-gray-900">
        {lines
          .map((l) => l.name)
          .join(", ")
          .replace(/, ([^,]*)$/, " e $1")}{" "}
        por Dia
        <ChartNote note={note} />
      </h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#e5e7eb" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatChartDate}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis
            yAxisId="money"
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            tickFormatter={formatAxisBRL}
            width={72}
            hide={narrow}
          />
          <YAxis
            yAxisId="percent"
            orientation="right"
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            tickFormatter={(v: number) => `${v}%`}
            width={48}
            hide={narrow}
          />
          <YAxis yAxisId="count" orientation="right" width={0} domain={[0, "auto"]} hide />
          <Tooltip
            itemSorter={(item) => order.get(String(item.name)) ?? 0}
            content={
              <ChartTooltip
                valueFormatter={(v, name) =>
                  (lines.find((l) => l.name === name)?.format ?? formatBRL)(v)
                }
              />
            }
          />
          <Legend
            wrapperStyle={{ fontSize: 12, color: "#6b7280" }}
            itemSorter={(item) => order.get(String(item.value)) ?? 0}
          />
          {lines.map((l) => (
            <Line
              key={l.key}
              yAxisId={l.axis}
              type="monotone"
              dataKey={l.key}
              name={l.name}
              stroke={l.color}
              strokeWidth={2}
              dot={{ r: 3, fill: l.color, stroke: "#ffffff", strokeWidth: 2 }}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// Taxa de carregamento (visitas à página ÷ cliques no link) e de conversão da página por dia.
function PageRatesChart({
  data,
  note,
}: {
  data: { date: string; loadRate: number | null; conversionRate: number | null }[];
  note: string;
}) {
  const narrow = useIsNarrow();
  const lines = [
    { key: "loadRate", name: "Taxa de Carregamento", color: "#3b5bdb" },
    { key: "conversionRate", name: "Taxa de Conversão da Página", color: "#059669" },
  ];
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-sm font-semibold text-gray-900">
        Taxa de Carregamento e Taxa de Conversão da Página por Dia
        <ChartNote note={note} />
      </h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#e5e7eb" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatChartDate}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            tickFormatter={(v: number) => `${v}%`}
            width={48}
            hide={narrow}
          />
          <Tooltip content={<ChartTooltip valueFormatter={(v) => formatRate(v)} />} />
          <Legend wrapperStyle={{ fontSize: 12, color: "#6b7280" }} />
          {lines.map((l) => (
            <Line
              key={l.key}
              type="monotone"
              dataKey={l.key}
              name={l.name}
              stroke={l.color}
              strokeWidth={2}
              dot={{ r: 3, fill: l.color, stroke: "#ffffff", strokeWidth: 2 }}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

const PIE_COLORS = ["#2563eb", "#f59e0b", "#7c3aed", "#059669", "#9ca3af", "#db2777", "#0891b2"];

function DonutChart({
  title,
  description,
  data,
  centerLabel,
  format,
  footer,
}: {
  title: string;
  description: string;
  data: PieSlice[];
  centerLabel: string;
  format: (value: number) => string;
  // Breve explicação embaixo da rosca: o que o dado significa.
  footer?: string;
}) {
  // Fatia em destaque (mouse sobre a rosca ou sobre a legenda): o centro passa
  // a mostrar essa fatia, em vez de abrir um tooltip por cima do total.
  const [active, setActive] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const share = (value: number) => (total > 0 ? formatRate((value / total) * 100) : "0,00%");
  const current = active !== null ? data[active] : undefined;

  return (
    <div className="@container rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="text-base font-bold text-gray-900">{title}</h3>
      <p className="mt-1 text-xs text-gray-500">{description}</p>
      {/* Em card estreito a legenda vai pra baixo da rosca, pra não cortar os nomes. */}
      <div className="mt-4 flex flex-col items-center gap-5 @lg:flex-row">
        <div className="relative h-[190px] w-[190px] flex-shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="label"
                innerRadius={66}
                outerRadius={90}
                paddingAngle={data.length > 1 ? 2 : 0}
                stroke="none"
                isAnimationActive={false}
                onMouseEnter={(_, index) => setActive(index)}
                onMouseLeave={() => setActive(null)}
              >
                {data.map((_, i) => (
                  <Cell
                    key={i}
                    fill={data[i].color ?? PIE_COLORS[i % PIE_COLORS.length]}
                    opacity={active === null || active === i ? 1 : 0.3}
                  />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">
            {current ? (
              <>
                <div className="max-w-full truncate text-[11px] font-semibold text-gray-600">
                  {current.label}
                </div>
                <div className="text-[15px] font-extrabold leading-tight text-gray-900">
                  {format(current.value)}
                </div>
                <div className="text-xs text-gray-500">{share(current.value)}</div>
              </>
            ) : (
              <>
                <div className="text-[15px] font-extrabold leading-tight text-gray-900">
                  {format(total)}
                </div>
                <div className="text-xs text-gray-500">{centerLabel}</div>
              </>
            )}
          </div>
        </div>
        <div className="w-full min-w-0 flex-1 space-y-1">
          {data.map((d, i) => (
            <div
              key={d.label}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              className={`flex items-center justify-between gap-3 rounded-md px-2 py-1 text-sm transition-colors ${
                active === i ? "bg-gray-100" : ""
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                  style={{ background: d.color ?? PIE_COLORS[i % PIE_COLORS.length] }}
                />
                <span className="break-words font-medium leading-tight text-gray-700">
                  {d.label}
                </span>
              </div>
              <div className="flex flex-shrink-0 items-center gap-2.5">
                <span className="font-bold text-gray-900">{format(d.value)}</span>
                <span className="w-14 text-right text-gray-500">{share(d.value)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {footer && (
        <p className="mt-4 border-t border-gray-100 pt-3 text-xs leading-relaxed text-gray-600">
          {footer}
        </p>
      )}
    </div>
  );
}

function PanelHeader({
  title,
  description,
  filter,
  onApplyFilter,
  loading,
  liveFilter,
}: {
  title: string;
  description: string;
  filter: FilterState;
  onApplyFilter: (filter: FilterState) => void;
  loading: boolean;
  liveFilter?: { value: string; options: string[]; onChange: (live: string) => void };
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-gray-200 pb-3 xl:flex-row xl:items-start xl:justify-between">
      <div>
        <h2 className="font-sans text-2xl font-extrabold text-gray-900">{title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">{description}</p>
      </div>
      <div className="flex flex-shrink-0 flex-wrap items-end gap-4 xl:justify-end">
        {liveFilter && <LiveFilter {...liveFilter} />}
        <DateRangeFilter key={JSON.stringify(filter)} applied={filter} onApply={onApplyFilter} loading={loading} />
      </div>
    </div>
  );
}

// A linha de total não tem `name`: é assim que as colunas de resultado do Resumo
// Geral sabem que ali não há o que somar.
type Column = {
  key: SortKey;
  label: string;
  format: (r: Metrics & { status?: string; name?: string }) => string;
};

// "Pausados" inclui anúncio pausado por conta própria, pelo conjunto ou pela campanha.
const STATUS_FILTERS: {
  key: string;
  label: string;
  match?: (status?: string) => boolean;
}[] = [
  { key: "todos", label: "Todos os status" },
  { key: "ativos", label: "Ativos", match: (status) => status === "Ativo" },
  {
    key: "pausados",
    label: "Pausados",
    match: (status) => !!status?.startsWith("Pausado"),
  },
];

// Miniatura do criativo na tabela; clicar abre a imagem ampliada por cima da tela.
// As imagens vêm da CDN da Meta com URL temporária, por isso <img> em vez de next/image.
function AdPreview({ row }: { row: Row }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const adLink = row.previewUrl ? (
    <a
      href={row.previewUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="text-blue-600 hover:underline"
    >
      Ver anúncio
    </a>
  ) : null;

  if (!row.thumbnailUrl) return adLink ?? <span className="text-gray-400">—</span>;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Ampliar imagem"
        className="inline-block cursor-zoom-in rounded-md transition-opacity hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={row.thumbnailUrl}
          alt={`Prévia do anúncio ${row.name}`}
          loading="lazy"
          className="h-[72px] w-[72px] rounded-md border border-gray-200 object-cover"
        />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Imagem do anúncio ${row.name}`}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full max-w-full cursor-default flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-gray-200 px-4 py-2.5 text-left">
              <div className="min-w-0 truncate text-sm font-semibold text-gray-900">{row.name}</div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar"
                className="flex-shrink-0 rounded-md px-2 py-0.5 text-lg leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                ×
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={row.imageUrl || row.thumbnailUrl}
              alt={`Imagem do anúncio ${row.name}`}
              className="max-h-[75vh] w-auto max-w-[90vw] object-contain"
            />
            {adLink && <div className="border-t border-gray-200 px-4 py-2.5 text-sm">{adLink}</div>}
          </div>
        </div>
      )}
    </>
  );
}

const ESSENTIAL_COLUMNS = new Set<SortKey>([
  "status",
  "spend",
  "conversations",
  "costPerConversation",
  "reach",
  "impressions",
  "ctrLink",
  "loadRate",
  "pageConversionRate",
  "hookRate",
  "videoP25",
  "videoP50",
  "videoP75",
  "videoP100",
]);

function LevelTable({
  title,
  rows,
  nameLabel,
  formatName = shortName,
  totalReach,
  showPreviewLink,
  kind,
  dotColor,
  hideColumns,
  videoMetrics,
}: {
  // Colunas que a origem dos dados não tem (o Google Ads não informa alcance).
  hideColumns?: SortKey[];
  // Hook rate e visualizações por faixa do vídeo (só fazem sentido na tabela de anúncios).
  videoMetrics?: boolean;
  // Bolinha colorida antes do nome (cor da loja), quando a tabela mistura lojas.
  dotColor?: (name: string) => string;
  // Sem tipo (Resumo Geral) a tabela mistura campanhas de tipos diferentes.
  kind?: Kind;
  title: string;
  rows: Row[];
  nameLabel: string;
  formatName?: (name: string) => string;
  // Alcance real (sem duplicar pessoas) do conjunto de linhas da tabela.
  totalReach: number | null;
  showPreviewLink?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [sortKey, setSortKey] = useState<SortKey>("spend");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showAll, setShowAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesStatus = STATUS_FILTERS.find((f) => f.key === statusFilter)?.match;
    const list = rows.filter(
      (r) =>
        (!q || r.name.toLowerCase().includes(q)) && (!matchesStatus || matchesStatus(r.status)),
    );
    return [...list].sort((a, b) => {
      const av = a[sortKey] ?? null;
      const bv = b[sortKey] ?? null;
      if (typeof av === "string" || typeof bv === "string") {
        const cmp = String(av ?? "").localeCompare(String(bv ?? ""), "pt-BR");
        return sortDir === "asc" ? cmp : -cmp;
      }
      const an = av === null ? -Infinity : av;
      const bn = bv === null ? -Infinity : bv;
      return sortDir === "asc" ? an - bn : bn - an;
    });
  }, [rows, search, statusFilter, sortKey, sortDir]);

  const costs = rows.map((r) => r.costPerConversation).filter((v): v is number => v !== null);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  // O total do Resumo Geral mistura abas diferentes: sem taxas da página nele.
  const hasPage = (r: { name?: string }) => (kind ? true : !!r.name);
  const columns: Column[] = [
    { key: "status", label: "Status", format: (r) => r.status || "—" },
    {
      key: "spend",
      label: "Valor Investido",
      format: (r) => formatBRL(r.spend),
    },
    kind
      ? {
          key: "conversations",
          label: KINDS[kind].result,
          format: (r) => formatNumber(r.conversations),
        }
      : {
          key: "conversations",
          label: "Resultados",
          format: (r) =>
            r.name ? `${formatNumber(r.conversations)} ${KINDS[kindOf(r.name)].unit}` : "—",
        },
    {
      key: "costPerConversation",
      label: kind ? KINDS[kind].cost : "Custo por Resultado",
      format: (r) => (kind || r.name ? formatBRL(r.costPerConversation) : "—"),
    },
    { key: "reach", label: "Alcance", format: (r) => formatNumber(r.reach) },
    {
      key: "impressions",
      label: "Impressões",
      format: (r) => formatNumber(r.impressions),
    },
    {
      key: "frequency",
      label: "Frequência",
      format: (r) => formatDecimal(r.frequency),
    },
    { key: "cpm", label: "CPM", format: (r) => formatBRL(r.cpm) },
    {
      key: "linkClicks",
      label: "Cliques",
      format: (r) => formatNumber(r.linkClicks),
    },
    { key: "cpcLink", label: "CPC", format: (r) => formatBRL(r.cpcLink) },
    { key: "ctrLink", label: "CTR", format: (r) => formatRate(r.ctrLink) },
    {
      key: "loadRate",
      label: "Taxa de Carregamento",
      format: (r) => formatRate(hasPage(r) ? r.loadRate : null),
    },
    {
      key: "pageConversionRate",
      label: "Taxa de Conversão da Página",
      format: (r) => formatRate(hasPage(r) ? r.pageConversionRate : null),
    },
    {
      key: "hookRate",
      label: "Hook Rate",
      format: (r) => formatRate(r.name && isImageAd(r.name) ? 0 : r.hookRate),
    },
    ...(
      [
        ["videoP25", "Visualizações 25%"],
        ["videoP50", "Visualizações 50%"],
        ["videoP75", "Visualizações 75%"],
        ["videoP100", "Visualizações 100%"],
      ] as const
    ).map(([key, label]) => ({
      key,
      label,
      format: (r: Metrics & { name?: string }) => formatNumber(r.name && isImageAd(r.name) ? 0 : r[key]),
    })),
  ];
  const VIDEO_KEYS: SortKey[] = ["hookRate", "videoP25", "videoP50", "videoP75", "videoP100"];

  // Por padrão só as colunas que o cliente acompanha; as demais ficam a um clique.
  const semTaxasDaPagina = kind === "lsq" || kind === "lsd" || kind === "promo";
  const PAGE_RATE_KEYS: SortKey[] = ["loadRate", "pageConversionRate"];
  const available = columns.filter(
    (c) =>
      !hideColumns?.includes(c.key) &&
      !(semTaxasDaPagina && PAGE_RATE_KEYS.includes(c.key)) &&
      (videoMetrics || !VIDEO_KEYS.includes(c.key)),
  );
  const visibleColumns = showAll ? available : available.filter((c) => ESSENTIAL_COLUMNS.has(c.key));
  const minWidth = 256 + (showPreviewLink ? 96 : 0) + visibleColumns.length * 112;

  // Com busca ativa a tabela mostra só parte das linhas, e o alcance real dessa
  // parte não é conhecido (somar contaria a mesma pessoa mais de uma vez).
  const summary =
    filtered.length > 0
      ? computeSummary(filtered, filtered.length === rows.length ? totalReach : null)
      : null;
  const emphasize = (key: SortKey) => key === "conversations" || key === "costPerConversation";

  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-600 hover:border-blue-500 hover:text-blue-600"
          >
            {showAll ? "Ver menos colunas" : "Ver todas as colunas"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por status"
              className="appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-3.5 pr-9 text-sm font-medium text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {STATUS_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={16}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400"
            />
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar ${nameLabel.toLowerCase()}...`}
            className="w-56 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full table-fixed text-sm" style={{ minWidth }}>
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500">
              <th
                onClick={() => toggleSort("name")}
                className="sticky left-0 z-20 w-40 cursor-pointer whitespace-nowrap bg-gray-50 px-2.5 py-2.5 text-left shadow-[1px_0_0_#e5e7eb] select-none hover:text-blue-600 md:w-64"
              >
                {nameLabel}
                {sortKey === "name" && (sortDir === "asc" ? " ▲" : " ▼")}
              </th>
              {showPreviewLink && (
                <th className="w-24 whitespace-nowrap px-2.5 py-2.5 text-center">Prévia</th>
              )}
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => toggleSort(col.key)}
                  className="w-28 cursor-pointer px-2.5 py-2.5 text-center select-none hover:text-blue-600"
                >
                  {col.label}
                  <HeaderTip label={col.label} />
                  {sortKey === col.key && (sortDir === "asc" ? " ▲" : " ▼")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((row, i) => (
              <tr
                key={row.id}
                className={`border-b border-gray-100 transition-colors hover:bg-blue-50 ${
                  i % 2 === 1 ? "bg-gray-50" : "bg-white"
                }`}
              >
                <td
                  className="sticky left-0 z-[1] w-40 break-words bg-inherit px-2.5 py-2.5 text-left font-medium text-gray-900 shadow-[1px_0_0_#e5e7eb] md:w-64"
                  title={row.name}
                >
                  {dotColor && (
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                      style={{ background: dotColor(row.name) }}
                    />
                  )}
                  {formatName(row.name)}
                </td>
                {showPreviewLink && (
                  <td className="w-24 px-2.5 py-2 text-center">
                    <AdPreview row={row} />
                  </td>
                )}
                {visibleColumns.map((col) => (
                  <td
                    key={col.key}
                    className={`w-28 px-2.5 py-2.5 text-center ${
                      emphasize(col.key) ? "font-semibold text-amber-600" : "text-gray-900"
                    }`}
                    style={{
                      background:
                        kind && col.key === "costPerConversation"
                          ? heatColor(row.costPerConversation, costs)
                          : undefined,
                    }}
                  >
                    {col.key === "status" ? <StatusBadge status={row.status} /> : col.format(row)}
                  </td>
                ))}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={visibleColumns.length + 1 + (showPreviewLink ? 1 : 0)}
                  className="px-2.5 py-6 text-center text-gray-400"
                >
                  {rows.length > 0
                    ? "Nenhum resultado para os filtros aplicados."
                    : "Nenhum resultado no período selecionado."}
                </td>
              </tr>
            )}
            {summary && filtered.length > 1 && (
              <tr className="sticky bottom-0 z-10 border-t-2 border-blue-200 bg-blue-50 font-semibold">
                <td className="sticky left-0 bg-inherit px-2.5 py-2.5 text-left text-gray-900 shadow-[1px_0_0_#e5e7eb]">
                  Total
                </td>
                {showPreviewLink && <td className="px-2.5 py-2.5 text-center text-gray-400">—</td>}
                {visibleColumns.map((col) => (
                  <td key={col.key} className="px-2.5 py-2.5 text-center text-gray-900">
                    {col.format(summary)}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// O alcance do total não é a soma das linhas (a mesma pessoa pode ser alcançada
// por várias delas): vem pronto da Meta para a campanha ou a conta inteira.
// Criativo de imagem (nome termina em IMG): a Meta às vezes conta pequenas
// reproduções de vídeo nele (imagem animada); para o cliente ficam zeradas.
const isImageAd = (name: string) => /[_-]IMG$/i.test(name.trim());

function computeSummary(rows: Row[], reach: number | null): Metrics {
  const sum = (fn: (r: Row) => number) => rows.reduce((s, r) => s + fn(r), 0);
  const spend = sum((r) => r.spend);
  const conversations = sum((r) => r.conversations);
  const firstReplies = sum((r) => r.firstReplies);
  const impressions = sum((r) => r.impressions);
  const linkClicks = sum((r) => r.linkClicks);
  const landingPageViews = sum((r) => r.landingPageViews);
  const pageClicks = sum((r) => r.pageClicks);
  const pageConversions = sum((r) => r.pageConversions);
  const videoRows = rows.filter((r) => !isImageAd(r.name));
  const videoSum = (fn: (r: Row) => number) => videoRows.reduce((s, r) => s + fn(r), 0);
  const video3SecViews = videoSum((r) => r.video3SecViews);
  const videoImpressions = videoSum((r) => r.impressions);
  const videoP25 = videoSum((r) => r.videoP25);
  const videoP50 = videoSum((r) => r.videoP50);
  const videoP75 = videoSum((r) => r.videoP75);
  const videoP100 = videoSum((r) => r.videoP100);

  return {
    spend,
    conversations,
    costPerConversation: conversations > 0 ? spend / conversations : null,
    firstReplies,
    replyRate: conversations > 0 ? (firstReplies / conversations) * 100 : null,
    impressions,
    reach,
    frequency: reach !== null && reach > 0 ? impressions / reach : null,
    cpm: impressions > 0 ? (spend / impressions) * 1000 : null,
    linkClicks,
    cpcLink: linkClicks > 0 ? spend / linkClicks : null,
    ctrLink: impressions > 0 ? (linkClicks / impressions) * 100 : null,
    conversationRate: linkClicks > 0 ? (conversations / linkClicks) * 100 : null,
    landingPageViews,
    pageClicks,
    pageConversions,
    loadRate: pageClicks > 0 ? (landingPageViews / pageClicks) * 100 : null,
    pageConversionRate: landingPageViews > 0 ? (pageConversions / landingPageViews) * 100 : null,
    video3SecViews,
    videoP25,
    videoP50,
    videoP75,
    videoP100,
    hookRate: videoImpressions > 0 ? (video3SecViews / videoImpressions) * 100 : null,
  };
}

// `fresh` fura o cache da CDN e busca direto na Meta (~10s). Sem ele a resposta
// vem do cache em milissegundos, podendo ter alguns minutos de idade.
async function fetchDashboard(range: DateRange | null, fresh: boolean): Promise<DashboardData> {
  const params = new URLSearchParams(range ?? {});
  if (fresh) params.set("fresh", String(Date.now()));
  const res = await fetch(`/api/dashboard?${params.toString()}`, {
    cache: "no-store",
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json;
}

const STALE_RETRY_MS = 10 * 1000;
const MAX_STALE_RETRIES = 4;
const LAST_DATA_KEY = "silhouette-experts-dashboard:ultimos-dados:7dias:v4";

// Conveniência: guarda a última resposta boa pra tela não ficar vazia se a Meta
// recusar uma consulta (ex.: limite de requisições).
function saveLastData(data: DashboardData) {
  try {
    localStorage.setItem(LAST_DATA_KEY, JSON.stringify(data));
  } catch {
    // Sem espaço ou sem permissão de armazenamento: segue sem o reforço.
  }
}

function readLastData(): DashboardData | null {
  try {
    const raw = localStorage.getItem(LAST_DATA_KEY);
    return raw ? (JSON.parse(raw) as DashboardData) : null;
  } catch {
    return null;
  }
}

function friendlyError(e: unknown) {
  const message = e instanceof Error ? e.message : "";
  if (/request limit|rate limit|too many calls/i.test(message)) {
    return "A Meta limitou temporariamente as consultas desta conta de anúncios. O dashboard volta a atualizar sozinho em alguns minutos.";
  }
  if (/failed to fetch|load failed|networkerror/i.test(message)) {
    return "A conexão caiu antes de a consulta terminar. O dashboard tenta de novo sozinho; se continuar, recarregue a página.";
  }
  return message ? `Erro ao carregar: ${message}` : "Erro ao carregar os dados.";
}

const NARROW_QUERY = "(max-width: 767px)";

function subscribeNarrow(callback: () => void) {
  const mq = window.matchMedia(NARROW_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

const panelListeners = new Set<() => void>();
function subscribePanel(callback: () => void) {
  panelListeners.add(callback);
  window.addEventListener("hashchange", callback);
  return () => {
    panelListeners.delete(callback);
    window.removeEventListener("hashchange", callback);
  };
}
function readPanel() {
  try {
    return decodeURIComponent(window.location.hash.slice(1)) || RESUMO_PANEL;
  } catch {
    return RESUMO_PANEL;
  }
}
function setPanelInUrl(key: string) {
  const base = window.location.pathname + window.location.search;
  window.history.replaceState(null, "", key === RESUMO_PANEL ? base : `${base}#${encodeURIComponent(key)}`);
  panelListeners.forEach((listener) => listener());
}

// O período escolhido fica guardado na aba do navegador, pra recarregar a página manter o
// mesmo filtro. Uma aba nova começa no período padrão.
const FILTER_KEY = "silhouette-filtro";
function saveFilter(filter: FilterState) {
  try {
    sessionStorage.setItem(FILTER_KEY, JSON.stringify(filter));
  } catch {
    // Sem armazenamento no navegador, o filtro vale só até recarregar.
  }
}
function readSavedFilter(): FilterState | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? "") as FilterState;
    return resolveFilter(saved) ? saved : null;
  } catch {
    return null;
  }
}

export default function Home() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(true);
  // Dados na tela são de outro período (filtro recém-trocado): esmaece até chegar o novo.
  const [stale, setStale] = useState(false);
  const [lastRefreshMs, setLastRefreshMs] = useState<number | null>(null);
  // A aba aberta fica no endereço (#aba): ao atualizar a página, volta nela e não no Resumo.
  const panel = useSyncExternalStore(subscribePanel, readPanel, () => RESUMO_PANEL);
  const setPanel = setPanelInUrl;
  const [closedStores, setClosedStores] = useState<Store[]>([]);
  // O menu lateral só existe do tablet pra cima; no celular vira a barra do topo.
  const [sidebarChoice, setSidebarChoice] = useState<boolean | null>(null);
  const sidebarCollapsed = sidebarChoice ?? false;
  const [lastLoadAt, setLastLoadAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<FilterState>({
    preset: DEFAULT_PRESET,
    customSince: "",
    customUntil: "",
  });
  const filterRef = useRef(filter);
  const manualFilter = useRef(false);
  const staleRetries = useRef(0);
  const latestLoad = useRef(0);

  const load = useCallback(async (fresh: boolean) => {
    // Resposta de um pedido antigo (ex.: o filtro mudou enquanto ele carregava) é ignorada.
    const loadId = ++latestLoad.current;
    const start = performance.now();
    let nextDelay = REFRESH_INTERVAL_MS;
    try {
      // O período padrão vai sem datas na URL: assim o endereço é sempre o mesmo e a
      // cópia guardada na CDN serve de um dia pro outro (o servidor calcula as datas).
      const isDefault = filterRef.current.preset === DEFAULT_PRESET;
      if (isDefault && !fresh) {
        // Abre na hora com os últimos dados vistos neste navegador, enquanto busca os novos.
        const saved = readLastData();
        if (saved) {
          setData((current) => current ?? saved);
          setLoading(false);
        }
      }
      const json = await fetchDashboard(isDefault ? null : resolveFilter(filterRef.current), fresh);
      if (loadId !== latestLoad.current) return;
      setError(null);
      // Nunca troca dados mais novos por uma cópia mais antiga do mesmo período.
      setData((current) =>
        current &&
        current.range.since === json.range.since &&
        current.range.until === json.range.until &&
        current.updatedAt > json.updatedAt
          ? current
          : json,
      );
      if (isDefault) saveLastData(json);
      setLastRefreshMs(performance.now() - start);
      // Cópia do cache com mais de 5 min: a CDN já está buscando a nova por trás,
      // então basta pedir de novo em instantes (sem outra rodada de consultas à Meta).
      // Poucas tentativas seguidas: se a nova não chegar (Meta fora do ar ou
      // limitando), volta ao ritmo normal.
      const isStale = Date.now() - Date.parse(json.updatedAt) > REFRESH_INTERVAL_MS;
      staleRetries.current = isStale ? staleRetries.current + 1 : 0;
      if (isStale && staleRetries.current <= MAX_STALE_RETRIES) nextDelay = STALE_RETRY_MS;
    } catch (e) {
      if (loadId !== latestLoad.current) return;
      setError(friendlyError(e));
      // Sem nada na tela, mostra os últimos dados salvos neste navegador.
      setData((current) => current ?? readLastData());
      // Falha passageira da Meta: tenta de novo sozinho, até 2 vezes seguidas.
      staleRetries.current += 1;
      if (staleRetries.current <= 2) nextDelay = 8 * 1000;
    } finally {
      if (loadId === latestLoad.current) {
        setLoading(false);
        setRefreshing(false);
        setStale(false);
        setLastLoadAt(Date.now() - (REFRESH_INTERVAL_MS - nextDelay));
      }
    }
  }, []);

  // Botão "Atualizar agora": fura o cache e busca direto na Meta.
  const refresh = useCallback(() => {
    setRefreshing(true);
    load(true);
  }, [load]);

  // Atualização automática: usa o cache da CDN, pra várias telas abertas
  // dividirem a mesma consulta à Meta em vez de cada uma fazer a sua.
  const autoRefresh = useCallback(() => {
    setRefreshing(true);
    load(false);
  }, [load]);

  useEffect(() => {
    // Carga inicial, já com o período guardado. O load só altera estado depois da resposta da API.
    const saved = readSavedFilter();
    if (saved) {
      filterRef.current = saved;
      manualFilter.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFilter(saved);
    }
    load(false);
  }, [load]);

  // Reagenda o próximo auto-refresh a partir do último carregamento (manual ou
  // automático), assim atualizar ou trocar o período reinicia a contagem.
  useEffect(() => {
    if (lastLoadAt === null) return;
    const delay = Math.max(0, REFRESH_INTERVAL_MS - (Date.now() - lastLoadAt));
    const timeout = setTimeout(autoRefresh, delay);
    return () => clearTimeout(timeout);
  }, [lastLoadAt, autoRefresh]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const applyFilter = (next: FilterState, manual = true) => {
    if (manual) manualFilter.current = true;
    filterRef.current = next;
    setFilter(next);
    if (manual) saveFilter(next);
    setStale(true);
    setRefreshing(true);
    load(false);
  };

  const secondsToNextRefresh =
    lastLoadAt === null
      ? null
      : Math.max(0, Math.ceil((lastLoadAt + REFRESH_INTERVAL_MS - now) / 1000));
  const nextRefreshLabel =
    secondsToNextRefresh === null
      ? null
      : `${Math.floor(secondsToNextRefresh / 60)}:${String(secondsToNextRefresh % 60).padStart(2, "0")}`;

  // Abas agrupadas por loja; dentro da loja, sempre na mesma ordem de tipo.
  const campaignTabs = useMemo(
    () =>
      (data?.levels.campaigns ?? [])
        .map((c) => ({ ...c, store: storeOf(c.name), kind: kindOf(c.name) }))
        .sort(
          (a, b) =>
            STORES.indexOf(a.store) - STORES.indexOf(b.store) ||
            KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
        ),
    [data],
  );
  const storeGroups = STORES.map((store) => ({
    store,
    items: campaignTabs.filter((c) => c.store === store),
  })).filter((g) => g.items.length > 0);
  const activeStore = MULTI_STORE
    ? STORES.find((store) => panel === storePanel(store))
    : undefined;
  const activeCampaign = campaignTabs.find((c) => c.id === panel);
  const activeKind = kindOf(activeCampaign?.name ?? "");
  // Cada aba abre no seu período padrão (LI35, LI36 e LE02: últimos 30 dias), a não ser que a pessoa já tenha escolhido um.
  useEffect(() => {
    if (!activeCampaign || manualFilter.current) return;
    const wanted = TAB_DEFAULT_PRESET[activeKind] ?? DEFAULT_PRESET;
    if (filterRef.current.preset !== wanted) {
      applyFilter({ preset: wanted, customSince: "", customUntil: "" }, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKind, !!activeCampaign]);
  // Filtro por número da live, só nas abas de Live Secreta; cada aba lembra a sua escolha.
  const [liveByPanel, setLiveByPanel] = useState<Record<string, string>>({});
  const liveOptions = useMemo(() => {
    if (!activeCampaign || (activeKind !== "lsq" && activeKind !== "lsd")) return [];
    return data?.liveTags?.[activeCampaign.id] ?? [];
  }, [data, activeCampaign, activeKind]);
  const chosenLive = activeCampaign ? (liveByPanel[activeCampaign.id] ?? "") : "";
  const selectedLive = liveOptions.includes(chosenLive) ? chosenLive : "";
  const liveFilter =
    activeCampaign && liveOptions.length > 0
      ? {
          value: selectedLive,
          options: liveOptions,
          onChange: (live: string) =>
            setLiveByPanel((current) => ({ ...current, [activeCampaign.id]: live })),
        }
      : undefined;
  // Com uma live escolhida, cards, gráficos e tabelas passam a mostrar só ela.
  const scopeRow: Row | undefined =
    (selectedLive ? data?.byLive?.[selectedLive] : undefined) ?? activeCampaign;
  const scopePrevious: Metrics | undefined = selectedLive
    ? data?.previousByLive?.[selectedLive]
    : activeCampaign
      ? data?.previousByCampaign[activeCampaign.id]
      : undefined;
  const scopeDaily: DailyPoint[] = selectedLive
    ? (data?.dailyByLive?.[selectedLive] ?? [])
    : activeCampaign
      ? (data?.dailyByCampaign[activeCampaign.id] ?? [])
      : [];
  const inScope = (r: Row) =>
    !!activeCampaign && r.campaignId === activeCampaign.id && (!selectedLive || r.live === selectedLive);
  const activeResult = KINDS[activeKind].result;
  const activeUnit = KINDS[activeKind].unit;
  // Quebras por idade, gênero e posicionamento: só da aba aberta,
  // pedidas depois que a tela principal já carregou.
  const [breakdownData, setBreakdownData] = useState<{
    group: string;
    value: NonNullable<DashboardData["resultBreakdowns"]>[string];
  }>();
  const breakdownGroup = activeCampaign ? `${activeCampaign.id}|${selectedLive}` : undefined;
  const rangeSince = data?.range.since;
  const rangeUntil = data?.range.until;
  const updatedAt = data?.updatedAt;
  useEffect(() => {
    if (!breakdownGroup || !rangeSince || !rangeUntil) return;
    let cancelled = false;
    const [groupId, liveTag] = breakdownGroup.split("|");
    const params = new URLSearchParams({
      breakdowns: groupId,
      since: rangeSince,
      until: rangeUntil,
      v: updatedAt ?? "",
    });
    if (liveTag) params.set("live", liveTag);
    fetch(`/api/dashboard?${params}`)
      .then((res) => res.json())
      .then((json) => {
        const value = json?.resultBreakdowns?.[groupId];
        if (!cancelled && value) setBreakdownData({ group: breakdownGroup, value });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [breakdownGroup, rangeSince, rangeUntil, updatedAt]);
  const breakdowns =
    breakdownData && breakdownData.group === breakdownGroup ? breakdownData.value : undefined;

  // Leads TS e NTS da planilha: só as abas de lançamento (LI35, LI36) usam, e vários
  // blocos delas dependem. Cada edição tem a sua planilha.
  const edition = EDITIONS[activeKind];
  const [leadsState, setLeadsState] = useState<{ edition: string; data?: LeadsData; error?: string }>();
  const needsLeads = !!edition;
  const editionId = edition?.id;
  useEffect(() => {
    if (!needsLeads || !editionId || !rangeSince || !rangeUntil) return;
    let cancelled = false;
    const params = new URLSearchParams({
      since: rangeSince,
      until: rangeUntil,
      edition: editionId,
      v: updatedAt ?? "",
    });
    fetch(`/api/leads?${params}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || json.error) throw new Error(json.error || "Erro ao ler a planilha de leads.");
        if (!cancelled) setLeadsState({ edition: editionId, data: json as LeadsData });
      })
      .catch((e) => {
        if (!cancelled)
          setLeadsState((current) => ({
            edition: editionId,
            data: current?.edition === editionId ? current.data : undefined,
            error: friendlyError(e),
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [needsLeads, editionId, rangeSince, rangeUntil, updatedAt]);
  const google = useGoogleData(edition?.id, data?.range, data?.updatedAt);
  const leadsOfEdition = leadsState?.edition === editionId ? leadsState : undefined;
  const leads = leadsOfEdition?.data;
  const leadsError = leadsOfEdition?.error;

  // Taxa de carregamento e de conversão da página por dia. Nas edições (LI35, LI36, LE02) a conversão usa os
  // leads da planilha (tráfego pago do Meta); no Webinário, os leads da campanha.
  const pageRatesNote =
    edition && leads
      ? "Carregamento: visitas à página ÷ cliques no link. Conversão: leads na planilha (tráfego pago do Meta) ÷ visitas à página."
      : "Carregamento: visitas à página ÷ cliques no link. Conversão: leads da campanha ÷ visitas à página.";
  const pageRates = scopeDaily.map((p) => {
    const day = leads?.daily.find((d) => d.date === p.date);
    const sheetLeads = day ? day.tsPaid - day.tsGoogle + (day.ntsPaid - day.ntsGoogle) : 0;
    return {
      date: p.date,
      loadRate: p.loadRate,
      conversionRate:
        edition && leads
          ? p.landingPageViews > 0
            ? (sheetLeads / p.landingPageViews) * 100
            : null
          : p.pageConversionRate,
    };
  });

  const periodLabel = data
    ? data.range.since === data.range.until
      ? formatFullDate(data.range.since)
      : `${formatFullDate(data.range.since)} a ${formatFullDate(data.range.until)}`
    : "";
  const headerProps = {
    filter,
    onApplyFilter: applyFilter,
    loading: refreshing,
  };
  const hasData = !!data && data.totals.impressions > 0;
  const whatsappCampaigns = campaignTabs.filter((c) => isLeadKind(c.kind));
  const resumoTotals = data ? withMessages(data.totals, whatsappCampaigns) : null;
  // Série diária de um grupo de produtos: investimento de todos eles, com os
  // leads (e o custo por lead) só dos produtos de captação.
  const dailyFor = (campaigns: typeof campaignTabs) =>
    (data?.dailyChart ?? []).map((day, i) => {
      let spend = 0;
      let conversations = 0;
      let whatsappSpend = 0;
      for (const c of campaigns) {
        const point = data?.dailyByCampaign[c.id]?.[i];
        if (!point) continue;
        spend += point.spend;
        if (isLeadKind(c.kind)) {
          conversations += point.conversations;
          whatsappSpend += point.spend;
        }
      }
      return {
        ...day,
        spend,
        conversations,
        costPerConversation: conversations > 0 ? whatsappSpend / conversations : null,
      };
    });

  // Resumo de uma loja: mesmos cards do Resumo Geral, só com as campanhas dela.
  const storeCampaigns = campaignTabs.filter((c) => c.store === activeStore);
  const storeWhatsapp = storeCampaigns.filter((c) => isLeadKind(c.kind));
  const storeData = activeStore ? data?.stores?.[activeStore] : undefined;
  const storeTotals = withMessages(
    storeData?.totals ?? computeSummary(storeCampaigns, null),
    storeWhatsapp,
  );
  const storePrevious =
    data && storeData
      ? withMessages(
          storeData.previousTotals,
          storeWhatsapp.flatMap((c) => data.previousByCampaign[c.id] ?? []),
        )
      : undefined;

  const sideItem = (key: string, label: string, icon: ReactNode, indent: boolean) => (
    <button
      key={key}
      onClick={() => setPanel(key)}
      title={sidebarCollapsed ? label : undefined}
      className={`mb-1 flex w-full items-center gap-2.5 rounded-lg border py-2 text-left text-[13.5px] font-medium transition-colors ${
        sidebarCollapsed ? "justify-center px-3" : indent ? "pl-5 pr-3" : "px-3"
      } ${
        panel === key
          ? "border-blue-500/50 bg-blue-500/15 text-white"
          : "border-transparent text-slate-300 hover:bg-white/5 hover:text-white"
      }`}
    >
      {icon}
      {!sidebarCollapsed && label}
    </button>
  );
  const mobileTab = (key: string, label: string, icon: ReactNode, strong = false) => (
    <button
      key={key}
      onClick={() => {
        setPanel(key);
        window.scrollTo({ top: 0 });
      }}
      className={`flex flex-shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 font-medium whitespace-nowrap ${
        strong ? "text-[11px] font-bold uppercase tracking-wider" : "text-[13px]"
      } ${
        panel === key
          ? "border-blue-500/50 bg-blue-500/15 text-white"
          : "border-white/10 text-slate-300"
      }`}
    >
      {icon}
      {label}
    </button>
  );
  const storeDot = (store: Store, size = "h-2.5 w-2.5") => (
    <span
      className={`inline-block flex-shrink-0 rounded-full ${size}`}
      style={{ background: STORE_COLORS[store] }}
    />
  );
  const resumoPrevious = data
    ? withMessages(
        data.previousTotals,
        whatsappCampaigns.flatMap((c) => data.previousByCampaign[c.id] ?? []),
      )
    : undefined;

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 md:flex">
      {/* Celular: barra fixa no topo com a logo e as abas em rolagem horizontal. */}
      <header className="sticky top-0 z-30 bg-[#0f172a] md:hidden">
        <div className="flex items-center justify-between gap-3 px-4 pt-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/foto-cliente.jpg"
                alt="Juliana Delamura"
                width={160}
                height={160}
                className="h-9 w-9 rounded-full object-cover ring-1 ring-white/20"
              />
              <span className="truncate text-sm font-semibold text-white">Juliana Delamura</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {data && (
                <>
                  Atualizado às{" "}
                  {new Date(data.updatedAt).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </>
              )}
            </div>
          </div>
          <button
            onClick={refresh}
            disabled={refreshing}
            className="flex flex-shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 disabled:opacity-60"
          >
            {refreshing && (
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-400/30 border-t-slate-200" />
            )}
            {refreshing ? "Atualizando..." : "Atualizar"}
          </button>
        </div>
        <nav className="flex gap-1.5 overflow-x-auto px-4 py-3">
          {mobileTab(RESUMO_PANEL, "Resumo Geral", <LayoutDashboard size={15} strokeWidth={2} />)}
          {storeGroups.map((group) => (
            <Fragment key={group.store}>
              {MULTI_STORE &&
                mobileTab(storePanel(group.store), group.store, storeDot(group.store), true)}
              {group.items.map((c) => {
                const Icon = KINDS[c.kind].icon;
                return mobileTab(c.id, KINDS[c.kind].tab, <Icon size={15} strokeWidth={2} />);
              })}
            </Fragment>
          ))}
        </nav>
      </header>

      <aside
        className={`sticky top-0 hidden h-screen flex-shrink-0 overflow-y-auto overflow-x-hidden bg-[#0f172a] py-4 transition-all duration-200 md:block ${
          sidebarCollapsed ? "w-[72px]" : "w-[240px]"
        }`}
      >
        <div className="mb-3 border-b border-white/10 px-5 pb-4">
          <div
            className={`flex items-center ${
              sidebarCollapsed ? "justify-center" : "justify-between gap-2"
            }`}
          >
            {!sidebarCollapsed && (
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Dashboard Juliana Delamura
              </div>
            )}
            <button
              onClick={() => setSidebarChoice(!sidebarCollapsed)}
              title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-white/20 text-slate-300 hover:border-blue-500/50 hover:text-white"
            >
              {sidebarCollapsed ? (
                <ChevronRight size={16} strokeWidth={2} />
              ) : (
                <ChevronLeft size={16} strokeWidth={2} />
              )}
            </button>
          </div>
          {!sidebarCollapsed && (
            <>
              <h1 className="mt-4 flex flex-col items-center gap-2 text-center">
                {/* Foto estática servida de /public; next/image não traz ganho aqui. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/foto-cliente.jpg"
                  alt="Juliana Delamura"
                  width={160}
                  height={160}
                  className="h-20 w-20 rounded-full object-cover ring-2 ring-white/15"
                />
                <span className="text-sm font-semibold leading-tight text-white">
                  Juliana Delamura
                </span>
              </h1>
            </>
          )}
        </div>
        <nav className="px-3">
          {sideItem(
            RESUMO_PANEL,
            "Resumo Geral",
            <LayoutDashboard size={17} strokeWidth={2} />,
            false,
          )}
          {storeGroups.map((group) => {
            const key = storePanel(group.store);
            const closed = closedStores.includes(group.store);
            return (
              <Fragment key={group.store}>
                {!MULTI_STORE ? null : sidebarCollapsed ? (
                  <>
                    <div className="mx-2 my-2 border-t border-white/10" />
                    {sideItem(key, group.store, storeDot(group.store, "h-3 w-3"), false)}
                  </>
                ) : (
                  // Nome da loja abre o resumo dela; a seta esconde ou mostra as campanhas.
                  <div
                    className={`mb-1 mt-3 flex items-center rounded-lg border transition-colors ${
                      panel === key
                        ? "border-blue-500/50 bg-blue-500/15 text-white"
                        : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <button
                      onClick={() => setPanel(key)}
                      className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left text-[11px] font-bold uppercase tracking-wider"
                    >
                      {storeDot(group.store)}
                      <span className="leading-tight">{group.store}</span>
                    </button>
                    <button
                      onClick={() =>
                        setClosedStores((list) =>
                          closed ? list.filter((s) => s !== group.store) : [...list, group.store],
                        )
                      }
                      title={closed ? "Mostrar campanhas" : "Esconder campanhas"}
                      aria-expanded={!closed}
                      className="flex-shrink-0 px-2 py-2 text-slate-400 hover:text-white"
                    >
                      <ChevronDown
                        size={15}
                        className={`transition-transform ${closed ? "-rotate-90" : ""}`}
                      />
                    </button>
                  </div>
                )}
                {(!closed || sidebarCollapsed) &&
                  group.items.map((c) => {
                    const Icon = KINDS[c.kind].icon;
                    return sideItem(
                      c.id,
                      sidebarCollapsed && MULTI_STORE
                        ? `${group.store} · ${KINDS[c.kind].tab}`
                        : KINDS[c.kind].tab,
                      <Icon size={17} strokeWidth={2} />,
                      MULTI_STORE,
                    );
                  })}
              </Fragment>
            );
          })}
        </nav>
        {data && (
          <div className={`mt-6 text-[11px] text-slate-400 ${sidebarCollapsed ? "px-3" : "px-5"}`}>
            {!sidebarCollapsed && (
              <>
                <div>
                  Atualizado em {new Date(data.updatedAt).toLocaleDateString("pt-BR")} às{" "}
                  {new Date(data.updatedAt).toLocaleTimeString("pt-BR")}
                </div>
                {lastRefreshMs !== null && (
                  <div className="mt-0.5">
                    Levou{" "}
                    {(lastRefreshMs / 1000).toLocaleString("pt-BR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    s para atualizar
                  </div>
                )}
                {!refreshing && nextRefreshLabel && (
                  <div className="mt-0.5">Próxima atualização em {nextRefreshLabel}</div>
                )}
              </>
            )}
            <button
              onClick={refresh}
              disabled={refreshing}
              title={sidebarCollapsed ? "Atualizar agora" : undefined}
              className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/5 text-center text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 ${
                sidebarCollapsed ? "px-2 py-2" : "px-3 py-1.5"
              }`}
            >
              {refreshing && (
                <span className="h-3 w-3 flex-shrink-0 animate-spin rounded-full border-2 border-slate-400/30 border-t-slate-200" />
              )}
              {!sidebarCollapsed && (refreshing ? "Atualizando..." : "Atualizar agora")}
              {sidebarCollapsed && !refreshing && "↻"}
            </button>
          </div>
        )}
      </aside>

      <main
        className={`min-w-0 flex-1 px-4 py-6 transition-opacity duration-300 sm:px-8 sm:py-8 ${
          stale && data ? "pointer-events-none opacity-40" : "opacity-100"
        }`}
      >
        {data && !error && now - Date.parse(data.updatedAt) > REFRESH_INTERVAL_MS + 60 * 1000 && (
          <div className="mb-6 flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-800">
            <span className="h-3.5 w-3.5 flex-shrink-0 animate-spin rounded-full border-2 border-blue-300 border-t-blue-700" />
            <span>
              Mostrando os dados de {new Date(data.updatedAt).toLocaleDateString("pt-BR")} às{" "}
              {new Date(data.updatedAt).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
              . Buscando os mais recentes…
            </span>
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
            {data && (
              <>
                {" "}
                Mostrando os dados de {new Date(data.updatedAt).toLocaleDateString("pt-BR")} às{" "}
                {new Date(data.updatedAt).toLocaleTimeString("pt-BR")}.
              </>
            )}
          </div>
        )}

        {loading && !data && <div className="text-gray-500">Carregando dados…</div>}

        {data && !activeCampaign && !activeStore && (
          <div>
            <PanelHeader
              title="Resumo Geral"
              description="Visão consolidada das campanhas de captação das Lives Secretas de quarta e de domingo, da Promo Diária, do LI35, do LI36, do LE02 e do Webinário LS no Meta Ads."
              {...headerProps}
            />

            {hasData && resumoTotals ? (
              <>
                <div className="mb-6 rounded-lg border-l-[3px] border-blue-600 bg-blue-50 px-4 py-3.5 text-[13.5px] leading-relaxed text-gray-700">
                  No período de <b className="text-gray-900">{periodLabel}</b>,{" "}
                  <b className="text-gray-900">{formatBRL(data.totals.spend)}</b> investidos
                  alcançaram <b className="text-gray-900">{formatNumber(data.totals.reach)}</b>{" "}
                  pessoas, com{" "}
                  <b className="text-gray-900">{formatNumber(data.totals.impressions)}</b>{" "}
                  impressões. As campanhas de captação (Live Secreta de quarta e de domingo, Promo Diária, LI35, LI36, LE02 e Webinário LS) geraram{" "}
                  <b className="text-gray-900">{formatNumber(resumoTotals.conversations)}</b>{" "}
                  leads, a{" "}
                  <b className="text-gray-900">{formatBRL(resumoTotals.costPerConversation)}</b> por
                  lead (considerando só o investimento dessas campanhas).
                </div>

                <KpiGrid
                  kind={LEAD_KIND}
                  showPageRates={false}
                  totals={resumoTotals}
                  previous={resumoPrevious}
                  previousRange={data.previousRange}
                />

                <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <DonutChart
                    title={MULTI_STORE ? "Investimento por Loja" : "Investimento por Campanha"}
                    description={`Como o valor investido no período se divide entre as ${MULTI_STORE ? "lojas" : "campanhas"}.`}
                    data={sliceByStore(data.levels.campaigns, (c) => c.spend)}
                    centerLabel="investidos"
                    format={formatBRL}
                  />
                  <DonutChart
                    title={MULTI_STORE ? "Impressões por Loja" : "Impressões por Campanha"}
                    description={`Como as impressões do período se dividem entre as ${MULTI_STORE ? "lojas" : "campanhas"}.`}
                    data={sliceByStore(data.levels.campaigns, (c) => c.impressions)}
                    centerLabel="impressões"
                    format={formatNumber}
                  />
                </div>
                <LevelTable
                  title="Todas as campanhas"
                  totalReach={data.totals.reach}
                  rows={data.levels.campaigns}
                  nameLabel="Campanha"
                  formatName={campaignLabel}
                  dotColor={(name) => (MULTI_STORE ? STORE_COLORS[storeOf(name)] : KIND_COLORS[kindOf(name)])}
                />
              </>
            ) : (
              <EmptyState />
            )}
          </div>
        )}

        {data && activeStore && (
          <div>
            <PanelHeader
              title={activeStore}
              description="Visão consolidada das campanhas da loja no Meta Ads."
              {...headerProps}
            />
            {storeTotals.impressions > 0 ? (
              <>
                <KpiGrid
                  kind={LEAD_KIND}
                  totals={storeTotals}
                  previous={storePrevious}
                  previousRange={data.previousRange}
                />
                <InvestimentoConversasChart
                  kind={LEAD_KIND}
                  data={dailyFor(storeCampaigns)}
                  note="(acumulado do dia entre as campanhas da loja)"
                />
                <LevelTable
                  title="Campanhas da loja"
                  totalReach={storeTotals.reach}
                  rows={storeCampaigns}
                  nameLabel="Campanha"
                  formatName={(name) => KINDS[kindOf(name)].tab}
                />
              </>
            ) : (
              <EmptyState />
            )}
          </div>
        )}

        {data && activeCampaign && (
          <div>
            <PanelHeader
              title={campaignLabel(activeCampaign.name)}
              description={KINDS[activeKind].description}
              {...headerProps}
              liveFilter={liveFilter}
            />
            {edition && !google.data && !google.error && (
              <div className="mb-6 text-gray-500">Carregando o Google Ads…</div>
            )}
            {edition && (google.data || google.error) && (
              <TsLeadsSection
                part="top"
                label={edition.label}
                spend={activeCampaign.spend + (google.data?.totals.spend ?? 0)}
                previousSpend={null}
                metaSpend={activeCampaign.spend}
                googleSpend={google.data?.totals.spend ?? 0}
                metaDaily={data.dailyByCampaign[activeCampaign.id] ?? []}
                googleDaily={google.data?.dailyChart ?? []}
                metaAdsets={data.levels.adsets.filter((r) => r.campaignId === activeCampaign.id)}
                metaAds={data.levels.ads.filter((r) => r.campaignId === activeCampaign.id)}
                googleAdsets={google.data?.levels.adsets ?? []}
                googleAds={google.data?.levels.ads ?? []}
                leads={leads}
                leadsError={leadsError}
                pageRates={pageRates}
                pageRatesNote={pageRatesNote}
              />
            )}
            {edition && (
              <SectionTitle
                icon={<MetaLogo />}
                note={`Campanhas de captação do ${edition?.label} no Facebook e no Instagram. Leads TS são as inscrições da planilha com a UTM do Meta (fb-paid-hot e fb-paid-cold) de quem já tem a Silhouette.`}
              >
                Meta Ads
              </SectionTitle>
            )}
            {(() => {
              // Lançamento (LI35/LI36): leads e custo por lead viram TS, pela planilha (UTM fb-paid-hot e fb-paid-cold).
              const useTs = !!edition && !!leads;
              const metaTs = leads ? leads.totals.tsPaid - leads.totals.tsGoogle : 0;
              const metaTsPrevious = leads
                ? leads.previousTotals.tsPaid - leads.previousTotals.tsGoogle
                : 0;
              const scoped = scopeRow ?? activeCampaign;
              const previous = scopePrevious;
              return (
                <KpiGrid
                  kind={activeKind}
                  showPageRates={activeKind !== "lsq" && activeKind !== "lsd" && activeKind !== "promo"}
                  totals={useTs ? withTsLeads(scoped, metaTs) : scoped}
                  previous={useTs && previous ? withTsLeads(previous, metaTsPrevious) : previous}
                  previousRange={data.previousRange}
                  resultLabel={useTs ? "Leads TS" : undefined}
                  costLabel={useTs ? "Custo por Lead TS" : undefined}
                />
              );
            })()}
            {(() => {
              // Lançamento (LI35/LI36): leads e custo por lead por dia viram TS, pela planilha (Meta = fb-paid-*).
              const useTs = !!edition && !!leads;
              const points = scopeDaily;
              const daily = useTs
                ? points.map((p) => {
                    const day = leads?.daily.find((d) => d.date === p.date);
                    const ts = day ? day.tsPaid - day.tsGoogle : 0;
                    return {
                      ...p,
                      conversations: ts,
                      costPerConversation: ts > 0 ? p.spend / ts : null,
                    };
                  })
                : points;
              const labels = useTs
                ? { resultLabel: "Leads TS", costLabel: "Custo por Lead TS" }
                : {};
              return (
                <>
                  <InvestimentoConversasChart kind={activeKind} data={daily} {...labels} />
                  <MetricasChart data={daily} />
                  {activeKind === "webinario" && <PageRatesChart note={pageRatesNote} data={pageRates} />}
                </>
              );
            })()}
            <LevelTable
              kind={activeKind}
              title="Campanhas"
              totalReach={(scopeRow ?? activeCampaign).reach}
              rows={(data.levels.realCampaigns ?? []).filter(inScope)}
              nameLabel="Campanha"
            />
            <LevelTable
              kind={activeKind}
              title="Conjuntos de anúncios"
              totalReach={(scopeRow ?? activeCampaign).reach}
              rows={data.levels.adsets.filter(inScope)}
              nameLabel="Conjunto"
            />
            <LevelTable
              kind={activeKind}
              title="Anúncios"
              totalReach={(scopeRow ?? activeCampaign).reach}
              rows={data.levels.ads.filter(inScope)}
              nameLabel="Anúncio"
              showPreviewLink
              videoMetrics={!!edition}
            />
            {(activeKind === "lsq" || activeKind === "lsd") && (
              <LivesComparison
                title={`Comparativo das Lives de ${activeKind === "lsq" ? "Quarta" : "Domingo"}`}
                rows={(data.levels.realCampaigns ?? []).filter(
                  (r) => r.campaignId === activeCampaign.id,
                )}
              />
            )}
            {breakdowns?.age && breakdowns.age.length > 0 && (scopeRow ?? activeCampaign).conversations > 0 && (
              <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
                <DonutChart
                  title={`${activeResult} por Idade`}
                  description={`Faixa de idade das pessoas que geraram ${activeUnit}.`}
                  data={breakdowns.age}
                  centerLabel={activeUnit}
                  format={formatNumber}
                />
                <DonutChart
                  title={`${activeResult} por Gênero`}
                  description={`Como ${KINDS[activeKind].article} ${activeUnit} do período se dividem entre mulheres e homens.`}
                  data={breakdowns.gender}
                  centerLabel={activeUnit}
                  format={formatNumber}
                />
                <DonutChart
                  title={`${activeResult} por Posicionamento`}
                  description="Em que lugar do Instagram ou do Facebook o anúncio apareceu antes do resultado."
                  data={breakdowns.placement}
                  centerLabel={activeUnit}
                  format={formatNumber}
                />
              </div>
            )}
            {edition && (
              <GoogleAdsSection
                google={google}
                label={edition.label}
                kind={activeKind}
                meta={activeCampaign}
                metaPrevious={data.previousByCampaign[activeCampaign.id]}
                metaDaily={data.dailyByCampaign[activeCampaign.id] ?? []}
                metaAdsets={data.levels.adsets.filter((r) => r.campaignId === activeCampaign.id)}
                metaAds={data.levels.ads.filter((r) => r.campaignId === activeCampaign.id)}
                leads={leads}
                leadsError={leadsError}
              />
            )}
            {edition && (
              <PesquisaSection
                edition={edition.id}
                label={edition.label}
                range={data.range}
                refreshKey={data.updatedAt}
              />
            )}
            {activeKind !== "webinario" && <GruposSection kind={activeKind} live={selectedLive} />}
          </div>
        )}
      </main>
    </div>
  );
}

type GoogleState = { data?: GoogleData; loading: boolean; error?: string };

// Google Ads da edição (LI35/LI36): buscado uma vez só e usado tanto na tabela do
// topo quanto na seção do Google Ads.
function useGoogleData(
  edition: string | undefined,
  range: DateRange | undefined,
  refreshKey: string | undefined,
): GoogleState {
  const since = range?.since;
  const until = range?.until;
  const key = edition && since && until && refreshKey ? `${edition}:${since}:${until}:${refreshKey}` : null;
  const [result, setResult] = useState<{ key: string; edition: string; data?: GoogleData; error?: string }>();

  useEffect(() => {
    if (!key || !edition || !since || !until || !refreshKey) return;
    let cancelled = false;
    const params = new URLSearchParams({ since, until, edition, v: refreshKey });
    fetch(`/api/google?${params}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || json.error) throw new Error(json.error || "Erro ao buscar o Google Ads.");
        if (!cancelled) setResult({ key, edition, data: json as GoogleData });
      })
      .catch((e) => {
        if (!cancelled) setResult({ key, edition, error: friendlyError(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [key, edition, since, until, refreshKey]);

  const fresh = key && result?.key === key ? result : undefined;
  const data = fresh?.data ?? (result?.edition === edition ? result?.data : undefined);
  return { data, loading: !!key && !fresh && !!data, error: fresh?.error };
}

type GoogleData = {
  range: DateRange;
  previousRange: DateRange;
  totals: Metrics;
  previousTotals: Metrics;
  levels: { campaigns: Row[]; adsets: Row[]; ads: Row[] };
  dailyChart: DailyPoint[];
};

// O Google Ads não informa alcance nem a visita à página de captura.
const GOOGLE_HIDDEN_COLUMNS: SortKey[] = ["reach", "frequency", "loadRate", "pageConversionRate"];

// Logos de marca em SVG próprio: o lucide-react não tem ícones de marca.
function MetaLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#0081FB" aria-hidden="true">
      <path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z" />
    </svg>
  );
}

function GoogleAdsLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <line x1="10.9" y1="5.6" x2="5" y2="16.2" stroke="#FBBC04" strokeWidth="6.4" strokeLinecap="round" />
      <line x1="13" y1="5.6" x2="19" y2="16.2" stroke="#4285F4" strokeWidth="6.4" strokeLinecap="round" />
      <circle cx="5" cy="16.2" r="3.2" fill="#34A853" />
    </svg>
  );
}

function SectionTitle({
  children,
  note,
  icon,
}: {
  children: ReactNode;
  note?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="mb-4 mt-10 border-b border-gray-200 pb-2">
      <h2 className="flex items-center gap-2.5 text-lg font-bold text-gray-900">
        {icon}
        {children}
      </h2>
      {note && <p className="mt-0.5 text-sm text-gray-500">{note}</p>}
    </div>
  );
}

// Leads TS e NTS da planilha para um nome de conjunto/grupo ou de anúncio, por plataforma.
type SheetByName = { platform: "meta" | "google"; name: string; ts: number; nts: number };

// Troca os leads e o custo por lead de um bloco pelos leads TS da planilha.
function withTsLeads(m: Metrics, ts: number): Metrics {
  return { ...m, conversations: ts, costPerConversation: ts > 0 ? m.spend / ts : null };
}

type LeadsCounts = {
  tsPaid: number;
  ntsPaid: number;
  tsOther: number;
  ntsOther: number;
  tsGoogle: number;
  ntsGoogle: number;
};
type LeadsData = {
  range: DateRange;
  previousRange: DateRange;
  totals: LeadsCounts;
  previousTotals: LeadsCounts;
  daily: ({ date: string } & LeadsCounts)[];
  withoutAnswer: number;
  byAdset: SheetByName[];
  byAd: SheetByName[];
};

type TsNtsDay = {
  date: string;
  metaSpend: number;
  googleSpend: number;
  tsMeta: number;
  tsGoogle: number;
  ntsMeta: number;
  ntsGoogle: number;
  // Inscrições sem UTM de pago (orgânico, e-mail, WhatsApp, sem UTM).
  tsOrganic: number;
  ntsOrganic: number;
};

function formatTableDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Uma tabela por dia com o investimento de cada plataforma e, ao lado, os leads
// TS e os leads NTS (por plataforma e total) com o custo por lead de cada um.
function TsNtsDailyTable({ rows }: { rows: TsNtsDay[] }) {
  const lines = [...rows].reverse().map((r) => ({
    ...r,
    spend: r.metaSpend + r.googleSpend,
    tsTotal: r.tsMeta + r.tsGoogle,
    ntsTotal: r.ntsMeta + r.ntsGoogle,
  }));
  const sum = lines.reduce(
    (a, l) => ({
      metaSpend: a.metaSpend + l.metaSpend,
      googleSpend: a.googleSpend + l.googleSpend,
      spend: a.spend + l.spend,
      tsMeta: a.tsMeta + l.tsMeta,
      tsGoogle: a.tsGoogle + l.tsGoogle,
      tsTotal: a.tsTotal + l.tsTotal,
      ntsMeta: a.ntsMeta + l.ntsMeta,
      ntsGoogle: a.ntsGoogle + l.ntsGoogle,
      ntsTotal: a.ntsTotal + l.ntsTotal,
      tsOrganic: a.tsOrganic + l.tsOrganic,
      ntsOrganic: a.ntsOrganic + l.ntsOrganic,
    }),
    {
      metaSpend: 0,
      googleSpend: 0,
      spend: 0,
      tsMeta: 0,
      tsGoogle: 0,
      tsTotal: 0,
      ntsMeta: 0,
      ntsGoogle: 0,
      ntsTotal: 0,
      tsOrganic: 0,
      ntsOrganic: 0,
    },
  );
  const cost = (spend: number, leads: number) => (leads > 0 ? spend / leads : null);
  const head = "px-2.5 py-2.5 text-center";
  const cell = "px-2.5 py-2.5 text-center";
  const columns: { label: string; get: (l: (typeof lines)[number] | typeof sum) => string; strong?: boolean }[] = [
    { label: "Investimento Meta", get: (l) => formatBRL(l.metaSpend) },
    { label: "Investimento Google", get: (l) => formatBRL(l.googleSpend) },
    { label: "Investimento Total", get: (l) => formatBRL(l.spend) },
    { label: "Leads TS Meta", get: (l) => formatNumber(l.tsMeta) },
    { label: "Leads TS Google", get: (l) => formatNumber(l.tsGoogle) },
    { label: "Leads TS Total", get: (l) => formatNumber(l.tsTotal), strong: true },
    { label: "Leads TS Orgânico", get: (l) => formatNumber(l.tsOrganic) },
    { label: "Custo por Lead TS", get: (l) => formatBRL(cost(l.spend, l.tsTotal)) },
    { label: "Leads NTS Meta", get: (l) => formatNumber(l.ntsMeta) },
    { label: "Leads NTS Google", get: (l) => formatNumber(l.ntsGoogle) },
    { label: "Leads NTS Total", get: (l) => formatNumber(l.ntsTotal), strong: true },
    { label: "Leads NTS Orgânico", get: (l) => formatNumber(l.ntsOrganic) },
    { label: "Custo por Lead NTS", get: (l) => formatBRL(cost(l.spend, l.ntsTotal)) },
  ];
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-gray-900">
        Investimento, Leads TS e Leads NTS por Dia
        <ChartNote note="(Meta, Google e Total são tráfego pago; o orgânico são as inscrições sem UTM de pago, sem investimento; mais recente primeiro)" />
      </h3>
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full text-sm" style={{ minWidth: 1500 }}>
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500">
              <th className="px-2.5 py-2.5 text-left">Data</th>
              {columns.map((c) => (
                <th key={c.label} className={head}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.date} className="border-b border-gray-100">
                <td className="px-2.5 py-2.5 text-left text-gray-900">{formatTableDate(l.date)}</td>
                {columns.map((c) => (
                  <td key={c.label} className={`${cell} ${c.strong ? "font-semibold text-gray-900" : ""}`}>
                    {c.get(l)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="sticky bottom-0 bg-gray-50 font-semibold">
              <td className="px-2.5 py-2.5 text-left">Total</td>
              {columns.map((c) => (
                <td key={c.label} className={cell}>
                  {c.get(sum)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Custo por lead TS de cada conjunto (público) ou anúncio (criativo): o gasto
// vem do Meta e os leads TS e NTS da planilha, cruzados pelo nome na UTM. Nomes
// iguais em campanhas diferentes são somados.
function TsByNameTable({
  title,
  note,
  nameLabel,
  metaRows,
  googleRows,
  sheetRows,
  showPreview,
}: {
  title: string;
  note: string;
  nameLabel: string;
  metaRows: Row[];
  googleRows: Row[];
  sheetRows: SheetByName[];
  // Miniatura do anúncio (o de maior gasto entre os de mesmo nome).
  showPreview?: boolean;
}) {
  type Platform = "meta" | "google";
  const spendBy = new Map<
    string,
    { platform: Platform; name: string; spend: number; leads: number; preview?: Row }
  >();
  const addRows = (rows: Row[], platform: Platform) => {
    for (const r of rows) {
      const key = `${platform}|${r.name}`;
      const item = spendBy.get(key) ?? { platform, name: r.name, spend: 0, leads: 0 };
      item.spend += r.spend;
      item.leads += r.conversations;
      if (!item.preview || r.spend > item.preview.spend) item.preview = r;
      spendBy.set(key, item);
    }
  };
  addRows(metaRows, "meta");
  addRows(googleRows, "google");
  // UTM que não foi substituída ({{ad.name}}, {{adset.name}}...) não vale: fica de fora.
  const sheet = new Map(
    sheetRows.filter((r) => !/[{}]/.test(r.name)).map((r) => [`${r.platform}|${r.name}`, r]),
  );
  const keys = new Set([...spendBy.keys(), ...sheet.keys()]);
  const lines = [...keys]
    .map((key) => {
      const m = spendBy.get(key);
      const sh = sheet.get(key) ?? { platform: "meta" as Platform, name: "", ts: 0, nts: 0 };
      const platform = m?.platform ?? sh.platform;
      const name = m?.name ?? sh.name;
      const spend = m?.spend ?? 0;
      return {
        key,
        platform,
        name,
        preview: m?.preview,
        spend,
        metaLeads: m?.leads ?? 0,
        ts: sh.ts,
        nts: sh.nts,
        inPlatform: !!m,
        cplTs: sh.ts > 0 && spend > 0 ? spend / sh.ts : null,
        cplAll: sh.ts + sh.nts > 0 && spend > 0 ? spend / (sh.ts + sh.nts) : null,
      };
    })
    .filter((l) => l.spend > 0 || l.ts + l.nts > 0)
    .sort((a, b) => b.spend - a.spend || b.ts - a.ts);
  const total = lines.reduce(
    (a, l) => ({
      spend: a.spend + l.spend,
      metaLeads: a.metaLeads + l.metaLeads,
      ts: a.ts + l.ts,
      nts: a.nts + l.nts,
    }),
    { spend: 0, metaLeads: 0, ts: 0, nts: 0 },
  );
  const costs = lines.map((l) => l.cplTs).filter((v): v is number => v !== null);
  const head = "px-2.5 py-2.5 text-center";
  const cell = "px-2.5 py-2.5 text-center";
  if (lines.length === 0) return null;
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-gray-900">
        {title}
        <ChartNote note={note} />
      </h3>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full text-sm" style={{ minWidth: 900 }}>
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500">
              <th className="px-2.5 py-2.5 text-left">{nameLabel}</th>
              <th className={head}>Plataforma</th>
              {showPreview && <th className={head}>Prévia</th>}
              <th className={head}>Investimento</th>
              <th className={head}>Leads (plataforma)</th>
              <th className={head}>Leads TS</th>
              <th className={head}>Leads NTS</th>
              <th className={head}>% de Leads TS</th>
              <th className={head}>Custo por Lead TS</th>
              <th className={head}>Custo por Lead (TS + NTS)</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className="border-b border-gray-100">
                <td className="px-2.5 py-2.5 text-left text-gray-900">
                  {l.name}
                  {!l.inPlatform && (
                    <span className="ml-2 text-xs text-gray-400">
                      (sem gasto no {l.platform === "google" ? "Google" : "Meta"})
                    </span>
                  )}
                </td>
                <td className={cell}>
                  <span className="inline-flex items-center gap-1.5">
                    {l.platform === "google" ? <GoogleAdsLogo size={16} /> : <MetaLogo size={16} />}
                    {l.platform === "google" ? "Google" : "Meta"}
                  </span>
                </td>
                {showPreview && (
                  <td className="w-24 px-2.5 py-2 text-center">
                    {l.preview ? <AdPreview row={l.preview} /> : <span className="text-gray-300">—</span>}
                  </td>
                )}
                <td className={cell}>{formatBRL(l.spend)}</td>
                <td className={cell}>{formatNumber(l.metaLeads)}</td>
                <td className={`${cell} font-semibold text-gray-900`}>{formatNumber(l.ts)}</td>
                <td className={cell}>{formatNumber(l.nts)}</td>
                <td className={cell}>
                  {formatRate(l.ts + l.nts > 0 ? (l.ts / (l.ts + l.nts)) * 100 : null)}
                </td>
                <td className={cell} style={{ background: heatColor(l.cplTs, costs) }}>
                  {formatBRL(l.cplTs)}
                </td>
                <td className={cell}>{formatBRL(l.cplAll)}</td>
              </tr>
            ))}
            <tr className="sticky bottom-0 bg-gray-50 font-semibold">
              <td className="px-2.5 py-2.5 text-left">Total</td>
              <td />
              {showPreview && <td />}
              <td className={cell}>{formatBRL(total.spend)}</td>
              <td className={cell}>{formatNumber(total.metaLeads)}</td>
              <td className={cell}>{formatNumber(total.ts)}</td>
              <td className={cell}>{formatNumber(total.nts)}</td>
              <td className={cell}>
                {formatRate(total.ts + total.nts > 0 ? (total.ts / (total.ts + total.nts)) * 100 : null)}
              </td>
              <td className={cell}>{formatBRL(total.ts > 0 ? total.spend / total.ts : null)}</td>
              <td className={cell}>
                {formatBRL(total.ts + total.nts > 0 ? total.spend / (total.ts + total.nts) : null)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Comparativo entre as lives de uma aba (quarta ou domingo): uma linha por live,
// somando as campanhas dela (formulário nativo e página).
function LivesComparison({ rows, title }: { rows: Row[]; title: string }) {
  const lives = new Map<
    string,
    {
      code: string;
      number: number;
      date: string;
      campaigns: number;
      spend: number;
      leads: number;
      impressions: number;
      clicks: number;
      active: boolean;
    }
  >();
  for (const r of rows) {
    const m = /^\[LS(\d+)_([QD])/i.exec(r.name.trim());
    if (!m) continue;
    const code = `LS${m[1]}_${m[2].toUpperCase()}`;
    const date = /(\d{2}\/\d{2}\/\d{2})\s*$/.exec(r.name)?.[1] ?? "";
    const live = lives.get(code) ?? {
      code,
      number: Number(m[1]),
      date,
      campaigns: 0,
      spend: 0,
      leads: 0,
      impressions: 0,
      clicks: 0,
      active: false,
    };
    live.campaigns += 1;
    live.spend += r.spend;
    live.leads += r.conversations;
    live.impressions += r.impressions;
    live.clicks += r.linkClicks;
    live.active = live.active || r.status === "Ativo";
    if (!live.date) live.date = date;
    lives.set(code, live);
  }
  const lines = [...lives.values()].sort((a, b) => b.number - a.number);
  if (lines.length === 0) return null;
  const costs = lines
    .map((l) => (l.leads > 0 ? l.spend / l.leads : null))
    .filter((v): v is number => v !== null);
  const head = "px-2.5 py-2.5 text-center";
  const cell = "px-2.5 py-2.5 text-center";
  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-gray-900">
        {title}
        <ChartNote note="(uma linha por live, somando as campanhas dela; custo por lead mais barato em destaque)" />
      </h3>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full text-sm" style={{ minWidth: 900 }}>
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500">
              <th className="px-2.5 py-2.5 text-left">Live</th>
              <th className={head}>Data</th>
              <th className={head}>Campanhas</th>
              <th className={head}>Valor Investido</th>
              <th className={head}>Leads</th>
              <th className={head}>Custo por Lead</th>
              <th className={head}>Impressões</th>
              <th className={head}>Cliques</th>
              <th className={head}>CTR</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const cost = l.leads > 0 ? l.spend / l.leads : null;
              return (
                <tr key={l.code} className="border-b border-gray-100">
                  <td className="px-2.5 py-2.5 text-left text-gray-900">
                    {l.code}
                    {l.active && <span className="ml-2 text-xs font-medium text-emerald-600">no ar</span>}
                  </td>
                  <td className={cell}>{l.date || "—"}</td>
                  <td className={cell}>{l.campaigns}</td>
                  <td className={cell}>{formatBRL(l.spend)}</td>
                  <td className={`${cell} font-semibold text-gray-900`}>{formatNumber(l.leads)}</td>
                  <td className={cell} style={{ background: heatColor(cost, costs) }}>
                    {formatBRL(cost)}
                  </td>
                  <td className={cell}>{formatNumber(l.impressions)}</td>
                  <td className={cell}>{formatNumber(l.clicks)}</td>
                  <td className={cell}>
                    {formatRate(l.impressions > 0 ? (l.clicks / l.impressions) * 100 : null)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Leads da planilha do LI35 (TS = já tem Silhouette, NTS = ainda não tem) que
// vieram de tráfego pago, com o custo por lead calculado sobre o investimento
// somado do Meta Ads e do Google Ads.
function TsLeadsSection({
  part = "rest",
  label,
  spend,
  previousSpend,
  metaSpend,
  googleSpend,
  metaDaily,
  googleDaily,
  metaAdsets,
  metaAds,
  googleAdsets,
  googleAds,
  leads,
  leadsError,
  pageRates,
  pageRatesNote,
}: {
  part?: "top" | "rest";
  label: string;
  spend: number;
  previousSpend: number | null;
  metaSpend: number;
  googleSpend: number;
  metaDaily: DailyPoint[];
  googleDaily: DailyPoint[];
  metaAdsets: Row[];
  metaAds: Row[];
  googleAdsets: Row[];
  googleAds: Row[];
  leads?: LeadsData;
  leadsError?: string;
  // Só a parte "top" usa: gráfico de taxa de carregamento e de conversão da página, logo abaixo do gráfico por dia.
  pageRates?: { date: string; loadRate: number | null; conversionRate: number | null }[];
  pageRatesNote?: string;
}) {
  const narrow = useIsNarrow();
  const data = leads;
  const loading = false;
  const error = leadsError;

  // Junta, por dia, o investimento de cada plataforma com os leads da planilha.
  const days: TsNtsDay[] = (data?.daily ?? []).map((d) => {
    const meta = metaDaily.find((x) => x.date === d.date)?.spend ?? 0;
    const google = googleDaily.find((x) => x.date === d.date)?.spend ?? 0;
    return {
      date: d.date,
      metaSpend: meta,
      googleSpend: google,
      tsMeta: d.tsPaid - d.tsGoogle,
      tsGoogle: d.tsGoogle,
      ntsMeta: d.ntsPaid - d.ntsGoogle,
      ntsGoogle: d.ntsGoogle,
      tsOrganic: d.tsOther,
      ntsOrganic: d.ntsOther,
    };
  });
  const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
  const cur = data?.totals;
  const prev = data?.previousTotals;
  const prevSpend = previousSpend !== null && previousSpend > 0 ? previousSpend : null;

  type Card = {
    label: string;
    trend: Trend;
    current: number | null;
    previous: number | null;
    format: (v: number | null) => string;
  };
  const cards: Card[] = cur && prev
    ? [
        {
          label: "Investimento (Meta + Google)",
          trend: "up",
          current: spend,
          previous: prevSpend,
          format: formatBRL,
        },
        {
          label: "Leads TS",
          trend: "up",
          current: cur.tsPaid,
          previous: prev.tsPaid,
          format: formatNumber,
        },
        {
          label: "Custo por Lead TS",
          trend: "down",
          current: ratio(spend, cur.tsPaid),
          previous: prevSpend !== null ? ratio(prevSpend, prev.tsPaid) : null,
          format: formatBRL,
        },
        {
          label: "Leads NTS",
          trend: "neutral",
          current: cur.ntsPaid,
          previous: prev.ntsPaid,
          format: formatNumber,
        },
        {
          label: "Leads TS Orgânico",
          trend: "neutral",
          current: cur.tsOther,
          previous: prev.tsOther,
          format: formatNumber,
        },
        {
          label: "Leads NTS Orgânico",
          trend: "neutral",
          current: cur.ntsOther,
          previous: prev.ntsOther,
          format: formatNumber,
        },
        {
          label: "% de Leads TS",
          trend: "up",
          current: pct(cur.tsPaid, cur.tsPaid + cur.ntsPaid),
          previous: pct(prev.tsPaid, prev.tsPaid + prev.ntsPaid),
          format: formatRate,
        },
        {
          label: "Custo por Lead (TS + NTS)",
          trend: "down",
          current: ratio(spend, cur.tsPaid + cur.ntsPaid),
          previous: prevSpend !== null ? ratio(prevSpend, prev.tsPaid + prev.ntsPaid) : null,
          format: formatBRL,
        },
      ]
    : [];

  // Parte "top": tabela por plataforma, gráfico e tabela por dia, no topo da aba.
  // Parte "rest": cartões e tabelas por público e por criativo, lá embaixo.
  if (part === "top") {
    if (error) return null;
    if (!data || !cur) return <div className="text-gray-500">Carregando a planilha de leads…</div>;
    return (
      <div className={`transition-opacity duration-300 ${loading ? "opacity-40" : ""}`}>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 text-sm font-semibold text-gray-900">
              Por plataforma
              <ChartNote note="(investimento de cada plataforma e os leads da planilha com a UTM dela; o orgânico são as inscrições sem UTM de pago, sem investimento)" />
            </h3>
            <table className="w-full text-sm" style={{ minWidth: 640 }}>
              <thead>
                <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500">
                  <th className="px-2.5 py-2.5 text-left">Plataforma</th>
                  <th className="px-2.5 py-2.5 text-center">Valor Investido</th>
                  <th className="px-2.5 py-2.5 text-center">Leads TS</th>
                  <th className="px-2.5 py-2.5 text-center">Leads NTS</th>
                  <th className="px-2.5 py-2.5 text-center">% de Leads TS</th>
                  <th className="px-2.5 py-2.5 text-center">Custo por Lead TS</th>
                  <th className="px-2.5 py-2.5 text-center">Custo por Lead (TS + NTS)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    name: "Meta Ads",
                    spend: metaSpend,
                    ts: cur.tsPaid - cur.tsGoogle,
                    nts: cur.ntsPaid - cur.ntsGoogle,
                  },
                  { name: "Google Ads", spend: googleSpend, ts: cur.tsGoogle, nts: cur.ntsGoogle },
                  { name: "Total tráfego pago", spend, ts: cur.tsPaid, nts: cur.ntsPaid },
                  // Inscrições sem UTM de pago (orgânico, e-mail, WhatsApp, sem UTM): não têm investimento.
                  { name: "Orgânico (sem UTM de pago)", spend: null, ts: cur.tsOther, nts: cur.ntsOther },
                  {
                    name: "Total geral (pago + orgânico)",
                    spend,
                    ts: cur.tsPaid + cur.tsOther,
                    nts: cur.ntsPaid + cur.ntsOther,
                  },
                ].map((row) => (
                  <tr
                    key={row.name}
                    className={`border-b border-gray-100 ${row.name.startsWith("Total") ? "bg-gray-50 font-semibold" : ""}`}
                  >
                    <td className="px-2.5 py-2.5 text-left text-gray-900">{row.name}</td>
                    <td className="px-2.5 py-2.5 text-center">{row.spend === null ? "—" : formatBRL(row.spend)}</td>
                    <td className="px-2.5 py-2.5 text-center">{formatNumber(row.ts)}</td>
                    <td className="px-2.5 py-2.5 text-center">{formatNumber(row.nts)}</td>
                    <td className="px-2.5 py-2.5 text-center">{formatRate(pct(row.ts, row.ts + row.nts))}</td>
                    <td className="px-2.5 py-2.5 text-center">
                      {row.spend === null ? "—" : formatBRL(ratio(row.spend, row.ts))}
                    </td>
                    <td className="px-2.5 py-2.5 text-center">
                      {row.spend === null ? "—" : formatBRL(ratio(row.spend, row.ts + row.nts))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-4 text-sm font-semibold text-gray-900">
              Investimento (Meta e Google), Leads TS e Leads NTS por Dia
              <ChartNote note="(barras: investimento de cada plataforma; linhas cheias: leads de tráfego pago e custo por lead, que aparece ao passar o mouse; linhas tracejadas: leads orgânicos, sem UTM de pago)" />
            </h3>
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart
                data={days.map((d) => {
                  const ts = d.tsMeta + d.tsGoogle;
                  const nts = d.ntsMeta + d.ntsGoogle;
                  const spend = d.metaSpend + d.googleSpend;
                  return {
                    date: d.date,
                    metaSpend: d.metaSpend,
                    googleSpend: d.googleSpend,
                    ts,
                    nts,
                    tsOrganic: d.tsOrganic,
                    ntsOrganic: d.ntsOrganic,
                    costTs: ts > 0 ? spend / ts : null,
                    costNts: nts > 0 ? spend / nts : null,
                  };
                })}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="#e5e7eb" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatChartDate}
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  minTickGap={16}
                />
                <YAxis
                  yAxisId="money"
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  tickFormatter={formatAxisBRL}
                  width={72}
                  hide={narrow}
                />
                <YAxis
                  yAxisId="count"
                  orientation="right"
                  allowDecimals={false}
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  tickFormatter={(v: number) => formatNumber(v)}
                  width={48}
                  hide={narrow}
                />
                <YAxis yAxisId="cost" orientation="right" width={0} domain={[0, "auto"]} hide />
                <Tooltip
                  content={
                    <ChartTooltip
                      valueFormatter={(v, name) =>
                        name?.startsWith("Investimento") || name?.startsWith("Custo")
                          ? formatBRL(v)
                          : formatNumber(v)
                      }
                    />
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12, color: "#6b7280" }} />
                <Bar
                  yAxisId="money"
                  stackId="investimento"
                  dataKey="metaSpend"
                  name="Investimento Meta"
                  fill="#93c5fd"
                  maxBarSize={22}
                />
                <Bar
                  yAxisId="money"
                  stackId="investimento"
                  dataKey="googleSpend"
                  name="Investimento Google"
                  fill="#86efac"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="ts"
                  name="Leads TS"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#2563eb", stroke: "#ffffff", strokeWidth: 2 }}
                />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="nts"
                  name="Leads NTS"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#f59e0b", stroke: "#ffffff", strokeWidth: 2 }}
                />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="tsOrganic"
                  name="Leads TS Orgânico"
                  stroke="#2563eb"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="ntsOrganic"
                  name="Leads NTS Orgânico"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                />
                <Line
                  yAxisId="cost"
                  type="monotone"
                  dataKey="costTs"
                  name="Custo por Lead TS"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#7c3aed", stroke: "#ffffff", strokeWidth: 2 }}
                  connectNulls
                />
                <Line
                  yAxisId="cost"
                  type="monotone"
                  dataKey="costNts"
                  name="Custo por Lead NTS"
                  stroke="#db2777"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#db2777", stroke: "#ffffff", strokeWidth: 2 }}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {pageRates && <PageRatesChart note={pageRatesNote ?? ""} data={pageRates} />}
          <TsNtsDailyTable rows={days} />
        <TsByNameTable
            title="Custo por Lead TS por Público (conjunto ou grupo)"
            note="(gasto de cada plataforma ÷ leads TS da planilha com a UTM do conjunto ou grupo; nomes iguais em campanhas diferentes são somados)"
            nameLabel="Conjunto / Grupo"
            metaRows={metaAdsets}
            googleRows={googleAdsets}
            sheetRows={data.byAdset ?? []}
          />
        <TsByNameTable
            title="Custo por Lead TS por Criativo (anúncio)"
            note="(gasto de cada plataforma ÷ leads TS da planilha com a UTM do anúncio; nomes iguais em conjuntos diferentes são somados)"
            nameLabel="Anúncio"
            metaRows={metaAds}
            googleRows={googleAds}
            sheetRows={data.byAd ?? []}
            showPreview
          />
      </div>
    );
  }

  return (
    <div>
      <SectionTitle
        icon={<FileSpreadsheet size={26} className="text-emerald-600" />}
        note={`Inscrições da planilha do ${label} que vieram de tráfego pago, separadas em TS (já tem Silhouette) e NTS (ainda não tem). O custo por lead usa o investimento do Meta Ads e do Google Ads.`}
      >
        Leads TS e NTS (planilha)
      </SectionTitle>
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {!data && !error && <div className="text-gray-500">Carregando a planilha de leads…</div>}
      {data && cur && (
        <div className={`transition-opacity duration-300 ${loading ? "opacity-40" : ""}`}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {cards.map((card) => (
              <Kpi
                key={card.label}
                label={card.label}
                value={card.format(card.current)}
                current={card.current}
                previous={card.previous}
                previousLabel={card.format(card.previous)}
                trend={card.trend}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Variação em relação ao período anterior ({formatFullDate(data.previousRange.since)} a{" "}
            {formatFullDate(data.previousRange.until)}). Ficam de fora do custo por lead{" "}
            {formatNumber(cur.tsOther + cur.ntsOther)} inscrições de outras origens (e-mail,
            WhatsApp ou sem UTM) no período.
          </p>

        </div>
      )}
    </div>
  );
}

type SurveyData = {
  range: DateRange;
  previousRange: DateRange;
  total: number;
  previousTotal: number;
  leads: number;
  previousLeads: number;
  daily: { date: string; leads: number; responses: number; rate: number | null }[];
  options: { fonte: string[]; campanha: string[]; publico: string[]; anuncio: string[] };
  questions: { key: string; title: string; data: { label: string; value: number }[] }[];
};

// O que cada gráfico da pesquisa significa, em linguagem simples.
const SURVEY_EXPLANATIONS: Record<string, string> = {
  maquina: "Mostra quais máquinas as respondentes têm. \"Outros\" soma os modelos menos citados.",
  frase:
    "Mostra em que momento a pessoa está com a Silhouette: comprou e deixou parada, usa e quer aprender mais ou usa e já teve problemas.",
  uso: "Mostra se a pessoa usa a Silhouette para trabalho ou como hobbie.",
  curso: "Mostra quantas pessoas já fizeram algum curso de Silhouette antes de responder.",
  desejo:
    "Resposta em texto livre sobre o que a pessoa mais quer fazer com a máquina. Respostas parecidas foram somadas e \"Outros\" junta as menos citadas.",
  objecao:
    "Resposta em texto livre sobre o que mais trava a pessoa de usar a máquina. Respostas parecidas foram somadas e \"Outros\" junta as menos citadas.",
  estado: "Mostra de qual estado são as respondentes.",
  idade: "Mostra a faixa de idade das respondentes.",
  canal: "Mostra por qual canal a pessoa conheceu a Ju / Silhouette Experts.",
  temperatura:
    "Mostra há quanto tempo a pessoa conhece a Ju: quanto mais tempo, mais aquecido é o público.",
  renda: "Mostra a renda mensal que a pessoa declarou.",
  silhouette:
    "Mostra quantas respondentes já têm a Silhouette (Sim) e quantas ainda não têm (Não).",
};

// Dados da pesquisa de leads do LI35 (aba "Respostas pesquisa" da planilha): um
// gráfico de rosca por pergunta, com filtros de fonte, campanha (posicionamento)
// e anúncio, no mesmo período do restante da aba.
function PesquisaSection({
  edition,
  label,
  range,
  refreshKey,
}: {
  edition: string;
  label: string;
  range: DateRange;
  refreshKey: string;
}) {
  const [filters, setFilters] = useState({ fonte: "", campanha: "", publico: "", anuncio: "" });
  const [result, setResult] = useState<{ key: string; data?: SurveyData; error?: string }>();
  const key = `${edition}:${range.since}:${range.until}:${filters.fonte}:${filters.campanha}:${filters.publico}:${filters.anuncio}:${refreshKey}`;

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      since: range.since,
      until: range.until,
      edition,
      fonte: filters.fonte,
      campanha: filters.campanha,
      publico: filters.publico,
      anuncio: filters.anuncio,
      v: refreshKey,
    });
    fetch(`/api/pesquisa?${params}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || json.error) throw new Error(json.error || "Erro ao ler a pesquisa.");
        if (!cancelled) setResult({ key, data: json as SurveyData });
      })
      .catch((e) => {
        if (!cancelled) setResult({ key, error: friendlyError(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [
    key,
    edition,
    range.since,
    range.until,
    filters.fonte,
    filters.campanha,
    filters.publico,
    filters.anuncio,
    refreshKey,
  ]);

  const fresh = result?.key === key ? result : undefined;
  const data = fresh?.data ?? result?.data;
  const loading = !fresh && !!data;
  const error = fresh?.error;

  const select = (
    label: string,
    value: string,
    options: string[],
    onChange: (v: string) => void,
  ) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-gray-500">
      {label}
      <span className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-3.5 pr-9 text-sm font-medium text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="">Todos</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400"
        />
      </span>
    </label>
  );

  return (
    <div>
      <SectionTitle
        icon={<ClipboardList size={26} className="text-violet-600" />}
        note={`Respostas da pesquisa de leads do ${label}, pela data em que a pessoa respondeu. Os filtros mudam todos os gráficos.`}
      >
        Dados da Pesquisa
      </SectionTitle>
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {!data && !error && <div className="text-gray-500">Carregando a pesquisa…</div>}
      {data && (
        <div className={`transition-opacity duration-300 ${loading ? "opacity-40" : ""}`}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {select("Fonte", filters.fonte, data.options.fonte, (v) =>
              setFilters((f) => ({ ...f, fonte: v })),
            )}
            {select("Campanha (posicionamento)", filters.campanha, data.options.campanha, (v) =>
              setFilters((f) => ({ ...f, campanha: v })),
            )}
            {select("Público (conjunto)", filters.publico, data.options.publico, (v) =>
              setFilters((f) => ({ ...f, publico: v })),
            )}
            {select("Anúncio", filters.anuncio, data.options.anuncio, (v) =>
              setFilters((f) => ({ ...f, anuncio: v })),
            )}
          </div>
          {(() => {
            const rate = data.leads > 0 ? (data.total / data.leads) * 100 : null;
            const previousRate =
              data.previousLeads > 0 ? (data.previousTotal / data.previousLeads) * 100 : null;
            return (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Kpi
                  label="Leads Totais (planilha)"
                  value={formatNumber(data.leads)}
                  current={data.leads}
                  previous={data.previousLeads}
                  previousLabel={formatNumber(data.previousLeads)}
                  trend="up"
                />
                <Kpi
                  label="Respostas da pesquisa"
                  value={formatNumber(data.total)}
                  current={data.total}
                  previous={data.previousTotal}
                  previousLabel={formatNumber(data.previousTotal)}
                  trend="up"
                />
                <Kpi
                  label="Taxa de resposta"
                  value={formatRate(rate)}
                  current={rate}
                  previous={previousRate}
                  previousLabel={formatRate(previousRate)}
                  trend="up"
                />
              </div>
            );
          })()}
          <p className="mt-2 text-xs text-gray-500">
            Variação em relação ao período anterior ({formatFullDate(data.previousRange.since)} a{" "}
            {formatFullDate(data.previousRange.until)}). O público de cada resposta vem do mesmo
            e-mail na aba de leads; quem veio por e-mail ou outra origem sem conjunto fica sem público.
          </p>

          <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-4 text-sm font-semibold text-gray-900">
              Leads, Respostas da Pesquisa e Taxa de Resposta por Dia
              <ChartNote note="(contagens no eixo da esquerda; taxa de resposta, em %, no eixo da direita)" />
            </h3>
            <ResponsiveContainer width="100%" height={320}>
              <ComposedChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#e5e7eb" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatChartDate}
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  minTickGap={16}
                />
                <YAxis
                  yAxisId="count"
                  allowDecimals={false}
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  tickFormatter={(v: number) => formatNumber(v)}
                  width={48}
                />
                <YAxis
                  yAxisId="rate"
                  orientation="right"
                  tick={AXIS_TICK}
                  axisLine={AXIS_LINE}
                  tickLine={false}
                  tickFormatter={(v: number) => `${Math.round(v)}%`}
                  width={48}
                  domain={[0, "auto"]}
                />
                <Tooltip
                  content={
                    <ChartTooltip
                      valueFormatter={(v, name) =>
                        name === "Taxa de Resposta" ? formatRate(v) : formatNumber(v)
                      }
                    />
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12, color: "#6b7280" }} />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="leads"
                  name="Leads"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#2563eb", stroke: "#ffffff", strokeWidth: 2 }}
                />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="responses"
                  name="Respostas da Pesquisa"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#7c3aed", stroke: "#ffffff", strokeWidth: 2 }}
                />
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="rate"
                  name="Taxa de Resposta"
                  stroke="#059669"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#059669", stroke: "#ffffff", strokeWidth: 2 }}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {data.total > 0 ? (
            <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {data.questions
                .filter((q) => q.data.length > 0)
                .map((q) => {
                  const total = q.data.reduce((sum, d) => sum + d.value, 0);
                  const top = q.data[0];
                  const second = q.data.find((d, i) => i > 0 && d.label !== "Outros");
                  const explanation = SURVEY_EXPLANATIONS[q.key];
                  const footer = [
                    explanation,
                    second && total > 0
                      ? `Em seguida vem ${second.label} (${formatRate((second.value / total) * 100)}).`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <DonutChart
                      key={q.key}
                      title={q.title}
                      description={
                        top && total > 0
                          ? `Mais comum: ${top.label} (${formatRate((top.value / total) * 100)}).`
                          : ""
                      }
                      data={q.data}
                      centerLabel="respostas"
                      format={formatNumber}
                      footer={footer}
                    />
                  );
                })}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-600 shadow-sm">
              Nenhuma resposta da pesquisa neste período com os filtros escolhidos.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Parte do Google Ads da aba de captação. Segue o mesmo período da parte da
// Meta e busca de novo sempre que o dashboard é atualizado (`refreshKey`).
function GoogleAdsSection({
  google,
  label,
  kind,
  meta,
  metaPrevious,
  metaDaily,
  metaAdsets,
  metaAds,
  leads,
  leadsError,
}: {
  google: GoogleState;
  label: string;
  kind: Kind;
  meta: Metrics;
  metaPrevious?: Metrics;
  metaDaily: DailyPoint[];
  metaAdsets: Row[];
  metaAds: Row[];
  leads?: LeadsData;
  leadsError?: string;
}) {
  const { data, loading, error } = google;

  type Card = {
    label: string;
    trend: Trend;
    get: (m: Metrics) => number | null;
    format: (v: number | null) => string;
  };
  // Leads do Google = inscrições TS da planilha com a UTM do Google (yt-paid-hot).
  const googleTs = leads?.totals.tsGoogle ?? null;
  const googleTsPrevious = leads?.previousTotals.tsGoogle ?? null;
  const cards: Card[] = [
    { label: "Valor Investido", trend: "up", get: (m) => m.spend, format: formatBRL },
    {
      label: "Leads TS",
      trend: "up",
      get: (m) => (m === data?.totals ? googleTs : googleTsPrevious),
      format: formatNumber,
    },
    {
      label: "Custo por Lead TS",
      trend: "down",
      get: (m) => {
        const ts = m === data?.totals ? googleTs : googleTsPrevious;
        return ts !== null && ts > 0 ? m.spend / ts : null;
      },
      format: formatBRL,
    },
    { label: "Impressões", trend: "up", get: (m) => m.impressions, format: formatNumber },
    { label: "Cliques", trend: "up", get: (m) => m.linkClicks, format: formatNumber },
    { label: "CTR", trend: "up", get: (m) => m.ctrLink, format: formatRate },
    { label: "CPC", trend: "down", get: (m) => m.cpcLink, format: formatBRL },
  ];
  const renderCard = (card: Card, index: number, list: Card[]) => {
    const current = data ? card.get(data.totals) : null;
    const previous = data ? card.get(data.previousTotals) : null;
    return (
      <Kpi
        key={card.label}
        label={card.label}
        value={card.format(current)}
        current={current}
        previous={previous}
        previousLabel={card.format(previous)}
        trend={card.trend}
        className={list.length % 2 === 1 && index === 0 ? "col-span-2 sm:col-span-1" : ""}
      />
    );
  };

  return (
    <div>
      <SectionTitle
        icon={<GoogleAdsLogo />}
        note={`Campanhas de captação do ${label} no Google Ads. Leads TS são as inscrições da planilha com a UTM do Google (yt-paid-hot) de quem já tem a Silhouette.`}
      >
        Google Ads
      </SectionTitle>
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {!data && !error && <div className="text-gray-500">Carregando dados do Google Ads…</div>}
      {data && (
        <div className={`transition-opacity duration-300 ${loading ? "opacity-40" : ""}`}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {cards.slice(0, 3).map(renderCard)}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {cards.slice(3).map(renderCard)}
            </div>
            <p className="text-xs text-gray-500">
              Variação em relação ao período anterior ({formatFullDate(data.previousRange.since)} a{" "}
              {formatFullDate(data.previousRange.until)}).
            </p>
          </div>
          {data.totals.impressions > 0 ? (
            <>
              <InvestimentoConversasChart
                kind={kind}
                data={
                  leads
                    ? data.dailyChart.map((p) => {
                        const ts = leads.daily.find((d) => d.date === p.date)?.tsGoogle ?? 0;
                        return {
                          ...p,
                          conversations: ts,
                          costPerConversation: ts > 0 ? p.spend / ts : null,
                        };
                      })
                    : data.dailyChart
                }
                resultLabel={leads ? "Leads TS" : undefined}
                costLabel={leads ? "Custo por Lead TS" : undefined}
              />
              <LevelTable
                kind={kind}
                title="Campanhas"
                totalReach={null}
                rows={data.levels.campaigns}
                nameLabel="Campanha"
                hideColumns={GOOGLE_HIDDEN_COLUMNS}
              />
              <LevelTable
                kind={kind}
                title="Grupos de anúncios"
                totalReach={null}
                rows={data.levels.adsets}
                nameLabel="Grupo"
                hideColumns={GOOGLE_HIDDEN_COLUMNS}
              />
              <LevelTable
                kind={kind}
                title="Anúncios"
                totalReach={null}
                rows={data.levels.ads}
                nameLabel="Anúncio"
                showPreviewLink
                hideColumns={GOOGLE_HIDDEN_COLUMNS}
              />
            </>
          ) : (
            <div className="mt-5 rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-600 shadow-sm">
              As campanhas de captação do Google Ads ainda não tiveram veiculação neste período.
              {data.levels.campaigns.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {data.levels.campaigns.map((c) => (
                    <li key={c.id}>
                      {c.name} <span className="text-gray-400">({c.status})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <TsLeadsSection
        label={label}
        spend={meta.spend + (data?.totals.spend ?? 0)}
        metaSpend={meta.spend}
        googleSpend={data?.totals.spend ?? 0}
        metaDaily={metaDaily}
        googleDaily={data?.dailyChart ?? []}
        metaAdsets={metaAdsets}
        metaAds={metaAds}
        googleAdsets={data?.levels.adsets ?? []}
        googleAds={data?.levels.ads ?? []}
        leads={leads}
        leadsError={leadsError}
        previousSpend={
          metaPrevious ? metaPrevious.spend + (data?.previousTotals.spend ?? 0) : null
        }
      />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
      Nenhuma campanha teve veiculação no período selecionado. Escolha outro período no filtro
      acima.
    </div>
  );
}
