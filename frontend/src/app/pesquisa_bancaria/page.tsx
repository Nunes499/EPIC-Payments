"use client";

import Image from "next/image";
import { FormEvent, useMemo, useState } from "react";
import { Search } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";

type BankCandidate = {
  candidate_id: string;
  searched_reference: string | null;
  bank_reference_code: string;
  holder_name: string;
  iban: string | null;
  match_type: string;
  match_score: number;
  movement_count: number;
  last_movement_date: string | null;
};

type BankSearchFields = {
  name: string;
  holder_number: string;
  send_code: string;
  iban: string;
};

const EMPTY_SEARCH_FIELDS: BankSearchFields = {
  name: "",
  holder_number: "",
  send_code: "",
  iban: "",
};

const SEARCH_FIELDS: {
  key: keyof BankSearchFields;
  label: string;
  placeholder: string;
  hint: string;
  maxLength: number;
}[] = [
  {
    key: "name",
    label: "Nome do titular",
    placeholder: "Nome completo ou parcial",
    hint: "Inclui nomes semelhantes",
    maxLength: 150,
  },
  {
    key: "holder_number",
    label: "N.º do titular",
    placeholder: "Ex.: 214741",
    hint: "Número original e variantes",
    maxLength: 64,
  },
  {
    key: "send_code",
    label: "Código de envio",
    placeholder: "Ex.: C214741",
    hint: "Correspondência exata e variantes",
    maxLength: 64,
  },
  {
    key: "iban",
    label: "IBAN",
    placeholder: "IBAN completo ou parcial",
    hint: "Mínimo de 6 algarismos",
    maxLength: 80,
  },
];

type BankSearchResponse = {
  candidates: BankCandidate[];
  total_candidates: number;
  has_more: boolean;
  next_offset: number | null;
};

type BankAssociatedCandidate = {
  candidate_id: string;
  bank_reference_code: string;
  holder_name: string;
  iban: string | null;
  association_reason: string;
};

type BankDocument = {
  file_id: number;
  filename: string;
  file_type: string;
  file_category: string;
  download_url: string;
};

type BankHistoryEvent = {
  event_id: string;
  event_date: string;
  movement_date: string | null;
  event_type: string;
  bank_reference_code: string;
  holder_name: string;
  iban: string | null;
  amount: string;
  reason_code: string;
  reason_description: string;
  collection_reference: string | null;
  message_id: string | null;
  original_message_id: string | null;
  recovery_part: number | null;
  related_file_id: number | null;
  documents: BankDocument[];
};

type BankHistoryResponse = {
  candidate_id: string;
  bank_reference_code: string;
  holder_name: string;
  iban: string | null;
  months: number;
  start_date: string;
  end_date: string;
  associated_candidates: BankAssociatedCandidate[];
  pending_candidates: BankAssociatedCandidate[];
  associated_codes: string[];
  associated_ibans: string[];
  events: BankHistoryEvent[];
};

const IBAN_GROUP_COLORS = [
  "#eaf5fb",
  "#c5e1f1",
];

const IBAN_LAST_GROUP_COLOR = "#075675";

function compactIban(value: string | null | undefined) {
  return (value || "").replace(/\s+/g, "");
}

function ibanGroups(value: string | null | undefined) {
  return compactIban(value).match(/.{1,4}/g) || [];
}

function ibanGroupColor(index: number, total: number) {
  if (index === total - 1) {
    return IBAN_LAST_GROUP_COLOR;
  }

  return IBAN_GROUP_COLORS[index % 2];
}

function ibanGroupTextColor(index: number, total: number) {
  return index === total - 1
    ? "#ffffff"
    : "#123f58";
}

function IbanDisplay({
  value,
  compact = false,
}: {
  value: string | null;
  compact?: boolean;
}) {
  const groups = ibanGroups(value);

  if (groups.length === 0) {
    return <span>&mdash;</span>;
  }

  return (
    <span
      role="group"
      aria-label={`IBAN ${groups.join(" ")}`}
      title={groups.join(" ")}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: compact ? "2px" : "5px",
        width: "100%",
        containerType: "inline-size",
        marginTop: "5px",
        maxWidth: "100%",
      }}
    >
      {groups.map((group, index) => (
        <span
          key={index}
          style={{
            display: "inline-block",
            padding: compact
              ? "4px 3px"
              : "5px 7px",
            borderRadius: "5px",
            background: ibanGroupColor(
              index,
              groups.length,
            ),
            color: ibanGroupTextColor(
              index,
              groups.length,
            ),
            fontFamily:
              'Consolas, "Courier New", monospace',
            fontSize: compact
              ? "clamp(10px, 5cqi, 14px)"
              : "17px",
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            wordBreak: "normal",
            lineHeight: 1.25,
          }}
        >
          {group}
        </span>
      ))}
    </span>
  );
}

function CopyIbanButton({
  value,
  disabled = false,
}: {
  value: string | null;
  disabled?: boolean;
}) {
  const normalized = compactIban(value);

  const [feedback, setFeedback] = useState<{
    value: string;
    success: boolean;
  } | null>(null);

  if (!normalized) return null;

  const currentFeedback =
    feedback?.value === normalized
      ? feedback
      : null;

  async function copyIban() {
    try {
      await navigator.clipboard.writeText(normalized);

      setFeedback({
        value: normalized,
        success: true,
      });
    } catch {
      setFeedback({
        value: normalized,
        success: false,
      });
    }
  }

  return (
    <span style={{
      display: "flex",
      alignItems: "center",
      flexWrap: "wrap",
      gap: "7px",
      marginTop: "9px",
    }}>
      <button
        type="button"
        disabled={disabled}
        onClick={copyIban}
        title="Copiar IBAN sem espa\u00e7os"
        style={{
          padding: "7px 12px",
          background: "#ffffff",
          border: "1px solid #cbdde9",
          borderRadius: "8px",
          color: "#087fca",
          fontSize: "11px",
          fontWeight: 800,
          cursor: disabled
            ? "not-allowed"
            : "pointer",
        }}
      >
        Copiar IBAN
      </button>

      <span
        aria-live="polite"
        style={{
          fontSize: "11px",
          fontWeight: 750,
          color: currentFeedback?.success
            ? "#217a3d"
            : "#c90d18",
          background: currentFeedback
            ? "#ffffff"
            : "transparent",
          borderRadius: "5px",
          padding: currentFeedback
            ? "3px 5px"
            : 0,
        }}
      >
        {currentFeedback
          ? currentFeedback.success
            ? "Copiado!"
            : "N\u00e3o foi poss\u00edvel copiar."
          : ""}
      </span>
    </span>
  );
}

const MOVEMENT_FILTERS = [
  { value: "", label: "Todos os movimentos" },
  { value: "normal", label: "Cobran\u00e7as" },
  { value: "returned", label: "Devolu\u00e7\u00f5es" },
  { value: "recovery", label: "Recupera\u00e7\u00f5es" },
];

function associationReasonLabel(reason: string) {
  const labels: Record<string, string> = {
    ambiguous_numeric_chain:
      "Variantes num\u00e9ricas amb\u00edguas.",
    possible_variant_different_iban:
      "Poss\u00edvel variante com IBAN diferente ou em falta.",
    uncertain_numeric_variant:
      "Variante num\u00e9rica ainda n\u00e3o confirmada.",
    same_name_iban_unrelated_reference:
      "Mesmo nome e IBAN, mas refer\u00eancia diferente.",
    manual_confirmation:
      "Associa\u00e7\u00e3o confirmada nesta consulta.",
  };

  return labels[reason] ||
    "Associa\u00e7\u00e3o a verificar.";
}

function formatDate(value: string | null) {
  if (!value) return "—";

  const [year, month, day] = value.split("-");

  if (!year || !month || !day) return value;

  return `${day}/${month}/${year}`;
}

function formatAmount(value: string) {
  const amount = Number(value);

  if (Number.isNaN(amount)) {
    return `${value} €`;
  }

  return new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "EUR",
  }).format(amount);
}

function eventTypeLabel(event: BankHistoryEvent) {
  if (event.event_type === "returned") {
    return "Devolução";
  }

  if (event.event_type === "recovery") {
    if (event.recovery_part === 2) {
      return "Retorno da recuperação";
    }

    return "Recuperação";
  }

  return "Cobrança normal";
}

function eventTypeColors(event: BankHistoryEvent) {
  if (event.event_type === "returned") {
    return {
      background: "#fff0f1",
      color: "#c90d18",
      border: "#f2c4c7",
    };
  }

  if (event.event_type === "recovery") {
    return {
      background: "#fff8df",
      color: "#8b6500",
      border: "#ead798",
    };
  }

  return {
    background: "#eef8f1",
    color: "#217a3d",
    border: "#c7e7d0",
  };
}

function statusColors(reasonCode: string) {
  if (reasonCode === "0000") {
    return {
      background: "#eaf8ee",
      color: "#24723d",
      border: "#bfe1c9",
    };
  }

  return {
    background: "#fff0f1",
    color: "#c90d18",
    border: "#f2c4c7",
  };
}

function documentLabel(document: BankDocument) {
  const type = document.file_type.toUpperCase();

  if (type === "PDF") return "Abrir PDF";
  if (type === "XML") return "Abrir XML";

  return "Abrir ficheiro";
}

function uniqueDocumentsByType(documents: BankDocument[]) {
  const unique = new Map<string, BankDocument>();

  documents.forEach((document) => {
    const key = `file-${document.file_id}`;

    if (!unique.has(key)) {
      unique.set(key, document);
    }
  });

  return Array.from(unique.values()).sort((a, b) => {
    const order: Record<string, number> = {
      pdf: 1,
      xml: 2,
    };

    return (
      (order[a.file_type.toLowerCase()] ?? 99) -
      (order[b.file_type.toLowerCase()] ?? 99)
    );
  });
}

function getInitialHistoryMonths(candidate: BankCandidate) {
  if (!candidate.last_movement_date) {
    return 3;
  }

  const movementDate = new Date(
    `${candidate.last_movement_date}T12:00:00`,
  );

  if (Number.isNaN(movementDate.getTime())) {
    return 3;
  }

  const today = new Date();

  const allowedPeriods = [3, 6, 12, 24, 36];

  for (const period of allowedPeriods) {
    const cutoff = new Date(
      today.getFullYear(),
      today.getMonth() - period,
      today.getDate(),
      0,
      0,
      0,
      0,
    );

    if (movementDate >= cutoff) {
      return period;
    }
  }

  return 36;
}

export default function PesquisaBancariaPage() {
  const [fields, setFields] =
    useState<BankSearchFields>({ ...EMPTY_SEARCH_FIELDS });

  const [lastSearchFields, setLastSearchFields] =
    useState<BankSearchFields | null>(null);

  const [totalCandidates, setTotalCandidates] = useState(0);

  const [nextOffset, setNextOffset] =
    useState<number | null>(null);

  const [confirmedCandidateIds, setConfirmedCandidateIds] =
    useState<string[]>([]);
  const [candidates, setCandidates] = useState<BankCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] =
    useState<BankCandidate | null>(null);
  const [history, setHistory] = useState<BankHistoryResponse | null>(null);
  const [months, setMonths] = useState(3);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [error, setError] = useState("");

  const busy = isSearching || isLoadingHistory;

  const [codeFilter, setCodeFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");

  const reasonOptions = useMemo(() => {
    const reasons = new Map<string, string>();

    for (const event of history?.events || []) {
      if (!event.reason_code) continue;

      if (
        !reasons.has(event.reason_code) ||
        !reasons.get(event.reason_code)
      ) {
        reasons.set(
          event.reason_code,
          event.reason_description || ""
        );
      }
    }

    return Array.from(reasons.entries())
      .sort(([first], [second]) =>
        first.localeCompare(second)
      );
  }, [history]);

  const visibleEvents = useMemo(() => {
    return (history?.events || []).filter((event) => {
      return (
        (!codeFilter ||
          event.bank_reference_code === codeFilter) &&
        (!typeFilter ||
          event.event_type === typeFilter) &&
        (!reasonFilter ||
          event.reason_code === reasonFilter)
      );
    });
  }, [history, codeFilter, typeFilter, reasonFilter]);

  const hasActiveFilters = Boolean(
    codeFilter || typeFilter || reasonFilter
  );

  function resetHistoryFilters() {
    setCodeFilter("");
    setTypeFilter("");
    setReasonFilter("");
  }

  const groupedEvents = useMemo(() => {
    if (!history) return [];

    const grouped = new Map<
      string,
      BankHistoryEvent[]
    >();

    visibleEvents.forEach((event) => {
      const key = event.event_date.slice(0, 7);

      const current = grouped.get(key) || [];
      current.push(event);
      grouped.set(key, current);
    });

    return Array.from(grouped.entries());
  }, [history, visibleEvents]);

  async function postBankRequest<T>(
    endpoint: string,
    payload: object,
    fallback: string,
  ): Promise<T> {
    const response = await fetch(
      `/api/backend/files/${endpoint}`,
      {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );

    if (!response.ok) {
      const body = await response.json().catch(() => null);

      const detail =
        typeof body?.detail === "string"
          ? body.detail
          : fallback;

      throw new Error(detail);
    }

    return await response.json() as T;
  }

  async function loadHistory(
    candidate: BankCandidate,
    selectedMonths: number,
    confirmedIds: string[] = [],
  ) {
    setIsLoadingHistory(true);
    setError("");

    if (
      selectedCandidate?.candidate_id !==
      candidate.candidate_id
    ) {
      setHistory(null);
    }

    setSelectedCandidate(candidate);

    try {
      const data = await postBankRequest<BankHistoryResponse>(
        "bank-history-v2",
        {
          candidate_id: candidate.candidate_id,
          holder_name: candidate.holder_name,
          months: selectedMonths,
          confirmed_candidate_ids: confirmedIds,
        },
        "Não foi possível carregar o histórico bancário.",
      );

      setHistory(data);
      setMonths(selectedMonths);
      setConfirmedCandidateIds(confirmedIds);

      setCodeFilter((previous) =>
        previous &&
        !data.associated_codes.includes(previous)
          ? ""
          : previous
      );

      setReasonFilter((previous) =>
        previous &&
        !data.events.some(
          (event) => event.reason_code === previous
        )
          ? ""
          : previous
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar o histórico bancário.",
      );
    } finally {
      setIsLoadingHistory(false);
    }
  }

  function clearSearch() {
    if (busy) return;

    resetHistoryFilters();

    setFields({ ...EMPTY_SEARCH_FIELDS });
    setLastSearchFields(null);
    setCandidates([]);
    setTotalCandidates(0);
    setNextOffset(null);
    setSelectedCandidate(null);
    setConfirmedCandidateIds([]);
    setHistory(null);
    setMonths(3);
    setError("");
  }

  async function handleSearch(event?: FormEvent) {
    event?.preventDefault();

    if (busy) return;

    const cleaned: BankSearchFields = {
      name: fields.name.trim(),
      holder_number: fields.holder_number.trim(),
      send_code: fields.send_code.trim(),
      iban: fields.iban.trim(),
    };

    if (!Object.values(cleaned).some(Boolean)) {
      setError("Preencha pelo menos um campo de pesquisa.");
      return;
    }

    if (cleaned.name && cleaned.name.length < 2) {
      setError("Introduza pelo menos 2 caracteres no nome.");
      return;
    }

    if (
      cleaned.holder_number &&
      !/^\d+$/.test(cleaned.holder_number.replace(/\s/g, ""))
    ) {
      setError("O número do titular deve conter algarismos.");
      return;
    }

    if (
      cleaned.send_code &&
      !/^[A-Z]*\d+$/i.test(cleaned.send_code.replace(/\s/g, ""))
    ) {
      setError("Introduza um código de envio válido.");
      return;
    }

    if (cleaned.iban) {
      const normalized = cleaned.iban.replace(/\s/g, "");

      if (
        !/^[A-Z0-9]+$/i.test(normalized) ||
        normalized.replace(/\D/g, "").length < 6
      ) {
        setError("Introduza pelo menos 6 algarismos do IBAN.");
        return;
      }
    }

    setIsSearching(true);
    setError("");
    setCandidates([]);
    setSelectedCandidate(null);
    setHistory(null);
    setMonths(3);
    setTotalCandidates(0);
    setNextOffset(null);
    setLastSearchFields(null);
    setConfirmedCandidateIds([]);
    resetHistoryFilters();

    try {
      const data = await postBankRequest<BankSearchResponse>(
        "bank-search-v2",
        { ...cleaned, offset: 0 },
        "Não foi possível efetuar a pesquisa bancária.",
      );

      setLastSearchFields(cleaned);
      setCandidates(data.candidates);
      setTotalCandidates(data.total_candidates);
      setNextOffset(data.has_more ? data.next_offset : null);

      if (data.candidates.length === 0) {
        setError(
          "Não foram encontrados resultados para a pesquisa efetuada.",
        );
      }

      // Never open history automatically.
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível efetuar a pesquisa bancária.",
      );
    } finally {
      setIsSearching(false);
    }
  }

  async function handleLoadMore() {
    if (busy || !lastSearchFields || nextOffset === null) {
      return;
    }

    setIsSearching(true);
    setError("");

    try {
      const data = await postBankRequest<BankSearchResponse>(
        "bank-search-v2",
        { ...lastSearchFields, offset: nextOffset },
        "Não foi possível carregar mais resultados.",
      );

      setCandidates((previous) => {
        const unique = new Map(
          previous.map((item) => [item.candidate_id, item]),
        );

        data.candidates.forEach((item) => {
          unique.set(item.candidate_id, item);
        });

        return Array.from(unique.values());
      });

      setTotalCandidates(data.total_candidates);
      setNextOffset(data.has_more ? data.next_offset : null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar mais resultados.",
      );
    } finally {
      setIsSearching(false);
    }
  }

  async function handleCandidateSelection(
    candidate: BankCandidate,
  ) {
    if (busy) return;

    const initialMonths = getInitialHistoryMonths(candidate);

    setMonths(initialMonths);
    setConfirmedCandidateIds([]);
    resetHistoryFilters();

    await loadHistory(candidate, initialMonths, []);
  }

  async function handlePeriodChange(
    selectedMonths: number,
  ) {
    if (!selectedCandidate || busy) return;

    await loadHistory(
      selectedCandidate,
      selectedMonths,
      confirmedCandidateIds,
    );
  }

  async function confirmAssociation(
    candidate: BankAssociatedCandidate,
  ) {
    if (!selectedCandidate || !history || busy) {
      return;
    }

    if (!history.pending_candidates.some(
      (item) => item.candidate_id ===
        candidate.candidate_id
    )) {
      return;
    }

    if (confirmedCandidateIds.length >= 100) {
      setError(
        "Limite de associa\u00e7\u00f5es manuais atingido."
      );
      return;
    }

    const accepted = window.confirm(
      "Confirma que o c\u00f3digo " +
      candidate.bank_reference_code +
      " pertence ao mesmo titular?\n\n" +
      "Verifique o nome, o c\u00f3digo de envio e o IBAN. " +
      "Esta inclus\u00e3o aplica-se apenas " +
      "\u00e0 consulta atual."
    );

    if (!accepted) return;

    const confirmed = Array.from(new Set([
      ...confirmedCandidateIds,
      candidate.candidate_id,
    ]));

    await loadHistory(
      selectedCandidate,
      months,
      confirmed,
    );
  }

  async function removeAssociation(candidateId: string) {
    if (!selectedCandidate || busy) return;

    if (!confirmedCandidateIds.includes(candidateId)) {
      return;
    }

    const confirmed = confirmedCandidateIds.filter(
      (item) => item !== candidateId
    );

    await loadHistory(
      selectedCandidate,
      months,
      confirmed,
    );
  }

  async function openDocument(
    document: BankDocument,
  ) {
    const previewWindow = window.open(
      "",
      "_blank",
    );

    if (!previewWindow) {
      setError(
        "O navegador bloqueou a janela do documento. Permita pop-ups para o EPIC Payments.",
      );
      return;
    }

    previewWindow.opener = null;

    previewWindow.document.write(`
      <!doctype html>
      <html lang="pt">
        <head>
          <meta charset="utf-8" />
          <title>A carregar documento...</title>
          <style>
            body {
              margin: 0;
              min-height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              font-family: Arial, Helvetica, sans-serif;
              background: #f5f8fb;
              color: #10233d;
            }

            .loading {
              text-align: center;
              font-size: 15px;
              font-weight: 700;
            }
          </style>
        </head>
        <body>
          <div class="loading">
            A carregar documento...
          </div>
        </body>
      </html>
    `);

    previewWindow.document.close();

    try {
      const response = await fetch(
        `/api/backend/files/${document.file_id}/download`,
        {
          method: "GET",
          cache: "no-store",
        },
      );

      if (!response.ok) {
        const body = await response.json().catch(() => null);

        throw new Error(
          body?.detail ||
            "Não foi possível abrir o documento.",
        );
      }

      const blob = await response.blob();

      const objectUrl = URL.createObjectURL(blob);

      previewWindow.location.href = objectUrl;

      window.setTimeout(
        () => {
          URL.revokeObjectURL(objectUrl);
        },
        5 * 60 * 1000,
      );

      setError("");
    } catch (err) {
      previewWindow.close();

      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível abrir o documento.",
      );
    }
  }


  function printHistory(filtered = false) {
    if (!history || !selectedCandidate || busy) return;

    const printEvents = filtered
      ? visibleEvents
      : history.events;

    if (printEvents.length === 0) return;

    const printWindow = window.open(
      "",
      "_blank",
      "width=980,height=760",
    );

    if (!printWindow) {
      setError(
        "O navegador bloqueou a janela de impressão. Permita pop-ups para o EPIC Payments e tente novamente.",
      );
      return;
    }

    const generatedAt = new Intl.DateTimeFormat("pt-PT", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date());

    const monthFormatter = new Intl.DateTimeFormat("pt-PT", {
      month: "long",
      year: "numeric",
    });

    const grouped = new Map<string, BankHistoryEvent[]>();

    printEvents.forEach((event) => {
      const key = event.event_date.slice(0, 7);
      const current = grouped.get(key) || [];
      current.push(event);
      grouped.set(key, current);
    });

    const escapeHtml = (value: string | null | undefined) =>
      String(value ?? "—")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");

    const printIban = (
      value: string | null,
    ) => {
      const groups = ibanGroups(value);

      if (groups.length === 0) {
        return "&mdash;";
      }

      return `
        <span class="iban-print">
          ${groups.map((group, index) => `
            <span
              class="iban-print-group"
              style="background:${ibanGroupColor(
                index,
                groups.length,
              )};color:${ibanGroupTextColor(
                index,
                groups.length,
              )}"
            >${escapeHtml(group)}</span>
          `).join("")}
        </span>
      `;
    };

    const eventsHtml = Array.from(grouped.entries())
      .map(([monthKey, events]) => {
        const monthDate = new Date(`${monthKey}-01T12:00:00`);
        const monthLabel = monthFormatter.format(monthDate);

        const cards = events
          .map((event) => {
            return `
              <article class="movement">
                <div class="movement-top">
                  <div>
                    <div class="badges">
                      <span class="badge">${escapeHtml(
                        eventTypeLabel(event),
                      )}</span>
                      <span class="badge">${escapeHtml(
                        event.reason_code,
                      )}</span>
                    </div>
                    <div class="movement-date">
                      ${escapeHtml(formatDate(event.event_date))}
                    </div>
                  </div>

                  <div class="amount">
                    ${escapeHtml(formatAmount(event.amount))}
                  </div>
                </div>

                <div class="movement-grid">
                  <div>
                    <span class="label">Referência cobrança</span>
                    <strong>${escapeHtml(
                      event.collection_reference || "—",
                    )}</strong>
                  </div>
                  <div>
                    <span class="label">Código de envio</span>
                    <strong>${escapeHtml(
                      event.bank_reference_code,
                    )}</strong>
                  </div>
                </div>

                <div class="reason">
                  ${escapeHtml(event.reason_description)}
                </div>

                <div class="movement-grid">
                  <div>
                    <span class="label">Nome do titular</span>
                    <strong>${escapeHtml(event.holder_name)}</strong>
                  </div>
                  <div>
                    <span class="label">IBAN enviado</span>
                    ${printIban(event.iban)}
                  </div>
                </div>

              </article>
            `;
          })
          .join("");

        return `
          <section class="month">
            <div class="month-title">${escapeHtml(monthLabel)}</div>
            ${cards}
          </section>
        `;
      })
      .join("");

    const reportHtml = `
      <!doctype html>
      <html lang="pt">
        <head>
          <meta charset="utf-8" />
          <title>Histórico Bancário - ${escapeHtml(
            selectedCandidate.holder_name,
          )}</title>
          <style>
            * {
              box-sizing: border-box;
            }

            @page {
              size: A4;
              margin: 9mm 10mm 11mm;
            }

            html,
            body {
              margin: 0;
              padding: 0;
              background: #ffffff;
              color: #000000;
              font-family: Arial, Helvetica, sans-serif;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }

            body {
              font-size: 9.4pt;
              line-height: 1.26;
            }

            .screen-actions {
              position: sticky;
              top: 0;
              z-index: 10;
              display: flex;
              justify-content: flex-end;
              gap: 8px;
              padding: 12px;
              background: #f2f2f2;
              border-bottom: 1px solid #cfcfcf;
            }

            .screen-actions button {
              height: 38px;
              padding: 0 16px;
              border: 1px solid #111111;
              border-radius: 6px;
              background: #111111;
              color: #ffffff;
              font-weight: 700;
              cursor: pointer;
            }

            .report {
              max-width: 190mm;
              margin: 0 auto;
            }

            .header {
              display: flex;
              align-items: flex-start;
              justify-content: space-between;
              gap: 18px;
              padding-bottom: 8px;
              border-bottom: 2px solid #000000;
            }

            .brand {
              display: flex;
              align-items: center;
              gap: 12px;
            }

            .brand img {
              width: 44mm;
              max-height: 19mm;
              object-fit: contain;
              object-position: left center;
              filter: grayscale(1) contrast(1.15);
            }

            .doc-meta {
              text-align: right;
              font-size: 8.5pt;
              color: #333333;
            }

            h1 {
              margin: 10px 0 2px;
              font-size: 19pt;
              letter-spacing: -0.4px;
            }

            .subtitle {
              margin: 0 0 9px;
              color: #333333;
              font-size: 8.7pt;
            }

            .holder {
              border: 1.5px solid #000000;
              border-radius: 8px;
              padding: 9px 10px;
              margin-bottom: 9px;
            }

            .holder-name {
              margin: 0 0 7px;
              font-size: 14.5pt;
              font-weight: 800;
            }

            .summary-grid,
            .movement-grid {
              display: grid;
              grid-template-columns: 1fr 1fr;
              gap: 8px;
            }

            .summary-grid > div,
            .movement-grid > div,
            .documents {
              border: 1px solid #bdbdbd;
              border-radius: 5px;
              padding: 8px 9px;
              overflow-wrap: anywhere;
            }

            .label {
              display: block;
              margin-bottom: 2px;
              color: #555555;
              font-size: 7.5pt;
              font-weight: 700;
              letter-spacing: 0.25px;
              text-transform: uppercase;
            }

            .iban-print {
              display: flex;
              flex-wrap: wrap;
              gap: 3px;
              margin-top: 4px;
            }

            .iban-print-group {
              display: inline-block;
              padding: 3px 4px;
              border-radius: 3px;
              color: #163449;
              font-family: Consolas, monospace;
              font-size: 10pt;
              font-weight: 800;
              white-space: nowrap;
              print-color-adjust: exact;
              -webkit-print-color-adjust: exact;
            }

            .period-line {
              display: flex;
              justify-content: space-between;
              gap: 10px;
              margin: 0 0 9px;
              padding: 5px 0;
              border-bottom: 1px solid #9a9a9a;
              font-size: 9pt;
            }

            .month {
              margin-top: 9px;
            }

            .month-title {
              padding: 4px 0;
              border-bottom: 1.5px solid #000000;
              font-size: 10.8pt;
              font-weight: 800;
              text-transform: capitalize;
            }

            .month {
              break-inside: auto;
              page-break-inside: auto;
            }

            .month-title {
              break-after: avoid-page;
              page-break-after: avoid;
            }

            .month-title + .movement {
              break-before: avoid-page;
              page-break-before: avoid;
            }

            .movement {
              orphans: 3;
              widows: 3;
            }

            .movement {
              margin-top: 6px;
              padding: 8px 9px;
              border: 1px solid #9e9e9e;
              border-left: 4px solid #000000;
              border-radius: 6px;
              break-inside: avoid;
              page-break-inside: avoid;
            }

            .movement-top {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              gap: 12px;
              margin-bottom: 5px;
            }

            .badges {
              display: flex;
              gap: 5px;
              flex-wrap: wrap;
              margin-bottom: 5px;
            }

            .badge {
              display: inline-block;
              padding: 2px 7px;
              border: 1px solid #000000;
              border-radius: 999px;
              background: #ffffff;
              color: #000000;
              font-size: 7.5pt;
              font-weight: 800;
              text-transform: uppercase;
            }

            .movement-date {
              font-size: 12pt;
              font-weight: 800;
            }

            .amount {
              font-size: 12.5pt;
              font-weight: 800;
              white-space: nowrap;
            }

            .reason {
              margin: 6px 0;
              padding: 6px 7px;
              border: 1px solid #c8c8c8;
              border-radius: 5px;
              background: #f5f5f5;
            }

            .documents {
              margin-top: 8px;
            }

            .footer {
              margin-top: 10px;
              padding-top: 6px;
              border-top: 1px solid #8f8f8f;
              color: #444444;
              font-size: 7.8pt;
            }

            .footer strong {
              color: #000000;
            }

            @media print {
              .screen-actions {
                display: none !important;
              }

              .report {
                max-width: none;
              }

              a {
                color: #000000 !important;
                text-decoration: none !important;
              }
            }
          </style>
        </head>

        <body>
          <div class="screen-actions">
            <button onclick="window.print()">
              Imprimir / Guardar PDF
            </button>
          </div>

          <main class="report">
            <header class="header">
              <div class="brand">
                <img
                  src="${window.location.origin}/branding/logo-epic-payments-dark.png"
                  alt="EPIC Payments"
                />
              </div>

              <div class="doc-meta">
                <strong>HISTÓRICO BANCÁRIO</strong><br />
                Emitido em ${escapeHtml(generatedAt)}
              </div>
            </header>

            <h1>Histórico Bancário</h1>
            <p class="subtitle">
              Registo documental dos movimentos bancários existentes no EPIC Payments.
            </p>

            <section class="holder">
              <div class="holder-name">
                ${escapeHtml(selectedCandidate.holder_name)}
              </div>

              <div class="summary-grid">
                <div>
                  <span class="label">Código de envio</span>
                  <strong>${escapeHtml(
                    selectedCandidate.bank_reference_code,
                  )}</strong>
                </div>

                <div>
                  <span class="label">IBAN enviado</span>
                  ${printIban(selectedCandidate.iban)}
                </div>
              </div>
            </section>

            <div class="period-line">
              <span>
                <strong>Período:</strong>
                ${escapeHtml(formatDate(history.start_date))}
                a
                ${escapeHtml(formatDate(history.end_date))}
              </span>

              <span>
                <strong>${printEvents.length}</strong>
                movimento${printEvents.length === 1 ? "" : "s"}
              </span>
            </div>

            <div class="holder">
              <span class="label">
                C&oacute;digos de envio associados
              </span>

              <strong>${escapeHtml(
                history.associated_codes.join(", ")
              )}</strong>

              <p>
                ${filtered
                  ? "Hist&oacute;rico filtrado"
                  : "Hist&oacute;rico completo"}
              </p>

              ${filtered ? `
                <div>
                  C&oacute;digo:
                  ${escapeHtml(
                    codeFilter || "Todos os c\u00f3digos"
                  )}
                </div>

                <div>
                  Tipo:
                  ${escapeHtml(
                    MOVEMENT_FILTERS.find(
                      (item) => item.value === typeFilter
                    )?.label || "Todos"
                  )}
                </div>

                <div>
                  Motivo banc&aacute;rio:
                  ${escapeHtml(
                    reasonFilter
                      ? [
                          reasonFilter,
                          reasonOptions.find(
                            ([code]) => code === reasonFilter
                          )?.[1]
                        ].filter(Boolean).join(" - ")
                      : "Todos os motivos"
                  )}
                </div>
              ` : ""}

              ${history.associated_candidates.some(
                (item) =>
                  item.association_reason ===
                    "manual_confirmation"
              ) ? `
                <p>
                  Inclui associa&ccedil;&otilde;es
                  confirmadas manualmente nesta consulta.
                </p>
              ` : ""}
            </div>

            ${eventsHtml}

            <footer class="footer">
              <strong>EPIC Payments · Documento interno</strong><br />
              Este relatório apresenta exclusivamente os movimentos bancários
              encontrados nos ficheiros processados no sistema. Não determina,
              por si só, se existe mensalidade paga, dívida ou regularização.
            </footer>
          </main>

          <script>
            window.addEventListener("load", function () {
              setTimeout(function () {
                window.focus();
              }, 150);
            });
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(reportHtml);
    printWindow.document.close();
  }

  return (
    <AppLayout>
      <main
        style={{
          padding: "24px 30px 42px",
        }}
      >
        <section
          style={{
            position: "relative",
            minHeight: "calc(100vh - 190px)",
            overflow: "hidden",
            background: "linear-gradient(145deg, rgba(255,255,255,.96), rgba(247,252,255,.92))",
            border: "1px solid rgba(148,185,211,.34)",
            borderRadius: "24px",
            boxShadow: "0 18px 50px rgba(20,72,105,.08)",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: "-210px",
              left: "-180px",
              width: "650px",
              height: "390px",
              border: "42px solid rgba(77,178,232,.09)",
              borderRadius: "50%",
              transform: "rotate(-18deg)",
              pointerEvents: "none",
            }}
          />

          <div
            style={{
              position: "absolute",
              right: "-210px",
              bottom: "-320px",
              width: "760px",
              height: "500px",
              border: "55px solid rgba(48,137,196,.07)",
              borderRadius: "50%",
              transform: "rotate(-14deg)",
              pointerEvents: "none",
            }}
          />

          <div
            style={{
              position: "relative",
              zIndex: 1,
              width: "100%",
              maxWidth: "1000px",
              margin: "0 auto",
              padding: "38px 34px 64px",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                marginBottom: "12px",
              }}
            >
              <Image
  src="/branding/logo-epic-payments-Blue.png"
  alt="EPIC Payments"
  width={320}
  height={160}
  priority
  style={{
    width: "220px",
    height: "auto",
    objectFit: "contain",
  }}
/>
            </div>

            <div
              style={{
                textAlign: "center",
              }}
            >
              <h1
                style={{
                  margin: 0,
                  color: "#10233d",
                  fontSize: "40px",
                  lineHeight: 1.1,
                  fontWeight: 750,
                  letterSpacing: "-1.3px",
                }}
              >
                Pesquisa Bancária
              </h1>

              <p
                style={{
                  maxWidth: "680px",
                  margin: "13px auto 0",
                  color: "#687080",
                  fontSize: "15px",
                  lineHeight: 1.6,
                }}
              >
                Consulte o histórico bancário através do nome, número do
                titular, código de envio ou IBAN.
              </p>
            </div>

            <form
              onSubmit={handleSearch}
              style={{
                position: "relative",
                marginTop: "38px",
                padding: "22px",
                background:
                  "rgba(255,255,255,.76)",
                border: "1px solid rgba(126,176,208,.30)",
                borderRadius: "20px",
                boxShadow: "0 12px 34px rgba(31,91,128,.07)",
              }}
            >
              <div
                style={{
                  marginBottom: "11px",
                  color: "#496276",
                  fontSize: "12px",
                  fontWeight: 750,
                  letterSpacing: "1.1px",
                  textTransform: "uppercase",
                }}
              >
                Pesquisar
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "18px",
                  }}
                >
                  {SEARCH_FIELDS.map((field) => (
                    <label
                      key={field.key}
                      style={{
                        display: "grid",
                        gap: "7px",
                        minWidth: 0,
                      }}
                    >
                      <span style={{
                        color: "#10233d",
                        fontSize: "13px",
                        fontWeight: 800,
                      }}>
                        {field.label}
                      </span>
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={busy}
                        inputMode={
                          field.key === "holder_number"
                            ? "numeric"
                            : "text"
                        }
                        value={fields[field.key]}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        onChange={(event) => {
                          const value = event.target.value;

                          setFields((previous) => ({
                            ...previous,
                            [field.key]: value,
                          }));
                        }}
                        style={{
                          width: "100%",
                          minWidth: 0,
                          height: "49px",
                          padding: "0 15px",
                          background: "#ffffff",
                          border: "1px solid #cbdde9",
                          borderRadius: "12px",
                          color: "#10233d",
                          fontSize: "14px",
                          boxSizing: "border-box",
                        }}
                      />
                      <span style={{
                        color: "#637b8e",
                        fontSize: "11px",
                      }}>
                        {field.hint}
                      </span>
                    </label>
                  ))}
                </div>

              </div>

              <div style={{
                display: "flex",
                gap: "12px",
                justifyContent: "flex-end",
                marginTop: "20px",
                flexWrap: "wrap",
              }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={clearSearch}
                  style={{
                    height: "54px",
                    padding: "0 22px",
                    border: "1px solid #cbdde9",
                    borderRadius: "15px",
                    background: "#ffffff",
                    color: "#496276",
                    fontWeight: 750,
                    cursor: busy ? "wait" : "pointer",
                  }}
                >
                  Limpar
                </button>

                <button
                  type="submit"
                  disabled={busy}
                  style={{
                    position: "relative",
                    zIndex: 2,
                    flexShrink: 0,
                    minWidth: "165px",
                    height: "54px",
                    padding: "0 27px",
                    border: "none",
                    borderRadius: "15px",
                    background:
                      "linear-gradient(135deg, #25a8e8 0%, #087fca 100%)",
                    color: "#ffffff",
                    fontSize: "14px",
                    fontWeight: 750,
                    cursor: isSearching
                      ? "wait"
                      : "pointer",
                    opacity: isSearching ? 0.78 : 1,
                    boxShadow:
                      "0 9px 22px rgba(8,127,202,.20)",
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "9px",
                    }}
                  >
                    <Search
                      size={18}
                      strokeWidth={2.4}
                      aria-hidden="true"
                    />
                    {isSearching
                      ? "A pesquisar..."
                      : "Pesquisar"}
                  </span>
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "11px",
                  marginTop: "17px",
                  padding: "14px 17px",
                  background: "rgba(233,246,253,.68)",
                  borderRadius: "13px",
                  color: "#637b8e",
                  fontSize: "13px",
                  lineHeight: 1.5,
                }}
              >
                <span
                  style={{
                    display: "grid",
                    placeItems: "center",
                    flex: "0 0 auto",
                    width: "22px",
                    height: "22px",
                    borderRadius: "50%",
                    background: "#168fd3",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 900,
                    fontStyle: "italic",
                  }}
                >
                  i
                </span>

                <span>
                  Preencha um ou mais campos. A pesquisa utiliza os dados
                  dos ficheiros bancários processados no EPIC Payments.
                </span>
              </div>
            </form>

            {error && (
              <div
                style={{
                  marginTop: "20px",
                  padding: "15px 18px",
                  border: "1px solid #f1c3c6",
                  background: "#fff4f5",
                  borderRadius: "14px",
                  color: "#b00d17",
                  fontSize: "13px",
                  fontWeight: 650,
                  lineHeight: 1.5,
                }}
              >
                {error}
              </div>
            )}

            {candidates.length > 0 && !selectedCandidate && (
              <div
                style={{
                  marginTop: "30px",
                }}
              >
                <div
                  style={{
                    marginBottom: "14px",
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      fontSize: "21px",
                      color: "#10233d",
                      fontWeight: 750,
                      letterSpacing: "-0.4px",
                    }}
                  >
                    Selecione o titular
                  </h2>

                  <p
                    style={{
                      margin: "6px 0 0",
                      color: "#637b8e",
                      fontSize: "13px",
                    }}
                  >
                    A apresentar {candidates.length} de {totalCandidates} resultados.
                    Selecione um cartão para consultar o histórico.
                  </p>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fill, minmax(min(100%, 270px), 1fr))",
                    gap: "14px",
                  }}
                >
                  {candidates.map((candidate) => (
                    <div
                      key={candidate.candidate_id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        minWidth: 0,
                        background: "#ffffff",
                        border: "1px solid #dce5eb",
                        borderRadius: "16px",
                        boxShadow:
                          "0 8px 22px rgba(0,0,0,.045)",
                      }}
                    >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleCandidateSelection(candidate)
                      }
                      style={{
                        flex: 1,
                        width: "100%",
                        minWidth: 0,
                        textAlign: "left",
                        padding: "17px",
                        background: "transparent",
                        border: "none",
                        borderRadius: "16px",
                        cursor: busy
                          ? "wait"
                          : "pointer",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: "12px",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              color: "#111111",
                              fontSize: "16px",
                              fontWeight: 750,
                            }}
                          >
                            {candidate.holder_name}
                          </div>

                          <div
                            style={{
                              marginTop: "6px",
                              color: "#637b8e",
                              fontSize: "12px",
                            }}
                          >
                            Código de envio
                          </div>

                          <div
                            style={{
                              marginTop: "2px",
                              color: "#262626",
                              fontSize: "14px",
                              fontWeight: 800,
                            }}
                          >
                            {candidate.bank_reference_code}
                          </div>
                        </div>

                        <span
                          style={{
                            padding: "6px 9px",
                            background: "#edf8fe",
                            border: "1px solid #c9e5f5",
                            borderRadius: "999px",
                            color: "#147db9",
                            fontSize: "11px",
                            fontWeight: 750,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {candidate.movement_count}{" "}
                          {candidate.movement_count === 1
                            ? "movimento"
                            : "movimentos"}
                        </span>
                      </div>

                      <div
                        style={{
                          marginTop: "14px",
                          paddingTop: "13px",
                          borderTop: "1px solid #ededee",
                          display: "grid",
                          gap: "8px",
                        }}
                      >
                        <div style={{
                          color: "#637b8e",
                          fontSize: "11px",
                        }}>
                          <span style={{
                            fontWeight: 800,
                            letterSpacing: ".4px",
                            textTransform: "uppercase",
                          }}>
                            IBAN enviado
                          </span>

                          <IbanDisplay
                            value={candidate.iban}
                            compact
                          />
                        </div>

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: "10px",
                            color: "#637b8e",
                            fontSize: "12px",
                          }}
                        >
                          <span>Último movimento</span>
                          <span
                            style={{
                              color: "#333333",
                              fontWeight: 700,
                            }}
                          >
                            {formatDate(
                              candidate.last_movement_date,
                            )}
                          </span>
                        </div>
                      </div>
                    </button>

                      {candidate.iban && (
                        <div style={{
                          padding: "0 17px 14px",
                          borderTop: "1px solid #edf1f4",
                        }}>
                          <CopyIbanButton
                            value={candidate.iban}
                            disabled={busy}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {nextOffset !== null && (
                  <div style={{
                    display: "flex",
                    justifyContent: "center",
                    marginTop: "20px",
                  }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleLoadMore}
                      style={{
                        padding: "12px 24px",
                        border: "1px solid #cbdde9",
                        borderRadius: "12px",
                        background: "#ffffff",
                        color: "#087fca",
                        fontWeight: 800,
                        cursor: busy ? "wait" : "pointer",
                      }}
                    >
                      {isSearching
                        ? "A carregar..."
                        : "Mostrar mais resultados"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {(selectedCandidate || isLoadingHistory) && (
              <div
                style={{
                  marginTop: "30px",
                }}
              >
                {selectedCandidate && (
  <div
    style={{
      padding: "22px 24px",
      background:
        "linear-gradient(135deg, #0d4565 0%, #082f49 100%)",
      borderRadius: "18px",
      color: "#ffffff",
      boxShadow: "0 12px 30px rgba(8, 47, 73, 0.18)",
    }}
  >
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "22px",
        flexWrap: "wrap",
      }}
    >
      <div>
        <div
          style={{
            color: "#8ed8fb",
            fontSize: "11px",
            fontWeight: 900,
            letterSpacing: "1px",
            textTransform: "uppercase",
          }}
        >
          Histórico Bancário
        </div>

        <h2
          style={{
            margin: "7px 0 0",
            color: "#ffffff",
            fontSize: "24px",
            lineHeight: 1.15,
            fontWeight: 850,
          }}
        >
          {selectedCandidate.holder_name}
        </h2>
      </div>

      <div
        style={{
          display: "flex",
          gap: "8px",
          flexWrap: "wrap",
          justifyContent: "flex-end",
        }}
      >
        <button
          type="button"
          onClick={() => printHistory(false)}
          disabled={busy || !history || history.events.length === 0}
          style={{
            height: "38px",
            padding: "0 15px",
            background: "#ffffff",
            color: "#10233d",
            border: "1px solid #ffffff",
            borderRadius: "10px",
            cursor:
              busy || !history || history.events.length === 0
                ? "not-allowed"
                : "pointer",
            opacity:
              busy || !history || history.events.length === 0
                ? 0.55
                : 1,
            fontWeight: 750,
            fontSize: "12px",
          }}
        >
          Imprimir histórico completo
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSelectedCandidate(null);
            setConfirmedCandidateIds([]);
            resetHistoryFilters();
            setHistory(null);
            setError("");
          }}
          style={{
            height: "38px",
            padding: "0 15px",
            background: "rgba(255,255,255,0.08)",
            color: "#ffffff",
            border: "1px solid rgba(255,255,255,0.18)",
            borderRadius: "10px",
            cursor: "pointer",
            fontWeight: 750,
            fontSize: "12px",
          }}
        >
          Alterar titular
        </button>
      </div>
    </div>

    <div
      style={{
        display: "grid",
        gridTemplateColumns:
          "repeat(auto-fit, minmax(190px, 1fr))",
        gap: "12px",
        marginTop: "19px",
      }}
    >
      <div
        style={{
          padding: "13px 14px",
          background: "rgba(255,255,255,0.07)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: "12px",
        }}
      >
        <div
          style={{
            color: "#a8cadc",
            fontSize: "11px",
          }}
        >
          Código de envio
        </div>

        <div
          style={{
            marginTop: "4px",
            color: "#ffffff",
            fontWeight: 850,
            fontSize: "14px",
          }}
        >
          {selectedCandidate.bank_reference_code}
        </div>
      </div>

      <div
        style={{
          padding: "13px 14px",
          background: "rgba(255,255,255,0.07)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: "12px",
        }}
      >
        <div
          style={{
            color: "#a8cadc",
            fontSize: "11px",
          }}
        >
          IBAN enviado
        </div>

        <div
          style={{
            marginTop: "4px",
            color: "#ffffff",
            fontWeight: 750,
            fontSize: "13px",
            wordBreak: "break-all",
          }}
        >
          <IbanDisplay
            value={selectedCandidate.iban}
          />
          <CopyIbanButton
            value={selectedCandidate.iban}
            disabled={busy}
          />
        </div>
      </div>
    </div>
  </div>
)}

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "14px",
                    marginTop: "20px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div
                      style={{
                        color: "#222222",
                        fontSize: "16px",
                        fontWeight: 750,
                      }}
                    >
                      Período do histórico
                    </div>

                    {history && (
                      <div
                        style={{
                          marginTop: "3px",
                          color: "#858a93",
                          fontSize: "12px",
                        }}
                      >
                        {formatDate(history.start_date)} até{" "}
                        {formatDate(history.end_date)}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: "7px",
                      flexWrap: "wrap",
                    }}
                  >
                    {[
                      [3, "3 meses"],
                      [6, "6 meses"],
                      [12, "1 ano"],
                      [24, "2 anos"],
                      [36, "3 anos"],
                    ].map(([value, label]) => {
                      const selected =
                        months === Number(value);

                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={isLoadingHistory}
                          onClick={() =>
                            handlePeriodChange(
                              Number(value),
                            )
                          }
                          style={{
                            height: "38px",
                            padding: "0 13px",
                            borderRadius: "10px",
                            border: selected
                              ? "1px solid #168fd3"
                              : "1px solid #dfe1e5",
                            background: selected
                              ? "#168fd3"
                              : "#ffffff",
                            color: selected
                              ? "#ffffff"
                              : "#454951",
                            fontSize: "12px",
                            fontWeight: 800,
                            cursor: isLoadingHistory
                              ? "wait"
                              : "pointer",
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {history && !isLoadingHistory && (
                  <div style={{
                    marginTop: "18px",
                    padding: "18px",
                    background: "#ffffff",
                    border: "1px solid #cbdde9",
                    borderRadius: "14px",
                  }}>
                    <div style={{
                      fontWeight: 800,
                      color: "#10233d",
                      marginBottom: "10px",
                    }}>
                      Códigos de envio associados
                    </div>

                    <div style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "8px",
                    }}>
                      {history.associated_codes.map((code) => (
                        <span
                          key={code}
                          style={{
                            padding: "7px 12px",
                            background: "#edf8fe",
                            border: "1px solid #c9e5f5",
                            borderRadius: "8px",
                            color: "#147db9",
                            fontSize: "13px",
                            fontWeight: 800,
                          }}
                        >
                          {code}
                        </span>
                      ))}
                    </div>

                    {history.associated_ibans.length > 1 && (
                      <p style={{
                        color: "#637b8e",
                        fontSize: "12px",
                        marginBottom: 0,
                      }}>
                        Este histórico contém movimentos de{" "}
                        {history.associated_ibans.length} IBAN distintos.
                      </p>
                    )}

                    {history.pending_candidates.length > 0 && (
                      <p style={{
                        color: "#8b6500",
                        background: "#fff8df",
                        padding: "10px",
                        borderRadius: "8px",
                        fontSize: "12px",
                        marginBottom: 0,
                      }}>
                        Existem {history.pending_candidates.length}{" "}
                        possíveis associações por confirmar,
                        ainda não incluídas neste histórico.
                      </p>
                    )}
                  </div>
                )}

                {history && !isLoadingHistory && (
                  <div style={{
                    marginTop: "18px",
                    padding: "18px",
                    background: "#ffffff",
                    border: "1px solid #cbdde9",
                    borderRadius: "14px",
                  }}>
                    <div style={{
                      fontWeight: 800,
                      color: "#10233d",
                      marginBottom: "14px",
                    }}>
                      Filtrar movimentos
                    </div>

                    <div style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                      gap: "14px",
                    }}>
                      <label style={{
                        display: "grid",
                        gap: "6px",
                        fontSize: "12px",
                        color: "#496276",
                        fontWeight: 750,
                      }}>
                        C&oacute;digo de envio

                        <select
                          value={codeFilter}
                          disabled={busy}
                          onChange={(event) =>
                            setCodeFilter(event.target.value)
                          }
                          style={{
                            width: "100%",
                            height: "43px",
                            padding: "0 12px",
                            background: "#ffffff",
                            border: "1px solid #cbdde9",
                            borderRadius: "9px",
                            color: "#10233d",
                            fontSize: "13px",
                          }}
                        >
                          <option value="">
                            Todos os c&oacute;digos
                          </option>

                          {history.associated_codes.map(
                            (code) => (
                              <option
                                key={code}
                                value={code}
                              >
                                {code}
                              </option>
                            )
                          )}
                        </select>
                      </label>

                      <label style={{
                        display: "grid",
                        gap: "6px",
                        fontSize: "12px",
                        color: "#496276",
                        fontWeight: 750,
                      }}>
                        Tipo de movimento

                        <select
                          value={typeFilter}
                          disabled={busy}
                          onChange={(event) =>
                            setTypeFilter(event.target.value)
                          }
                          style={{
                            width: "100%",
                            height: "43px",
                            padding: "0 12px",
                            background: "#ffffff",
                            border: "1px solid #cbdde9",
                            borderRadius: "9px",
                            color: "#10233d",
                            fontSize: "13px",
                          }}
                        >
                          {MOVEMENT_FILTERS.map((item) => (
                            <option
                              key={item.value}
                              value={item.value}
                            >
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{
                        display: "grid",
                        gap: "6px",
                        fontSize: "12px",
                        color: "#496276",
                        fontWeight: 750,
                        minWidth: 0,
                      }}>
                        Motivo banc&aacute;rio

                        <select
                          value={reasonFilter}
                          disabled={busy}
                          onChange={(event) =>
                            setReasonFilter(event.target.value)
                          }
                          style={{
                            width: "100%",
                            minWidth: 0,
                            height: "43px",
                            padding: "0 12px",
                            background: "#ffffff",
                            border: "1px solid #cbdde9",
                            borderRadius: "9px",
                            color: "#10233d",
                            fontSize: "13px",
                          }}
                        >
                          <option value="">
                            Todos os motivos
                          </option>

                          {reasonOptions.map(
                            ([code, description]) => (
                              <option
                                key={code}
                                value={code}
                                title={description}
                              >
                                {description
                                  ? `${code} \u2014 ${description}`
                                  : code}
                              </option>
                            )
                          )}
                        </select>
                      </label>
                    </div>

                    <div style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      marginTop: "15px",
                    }}>
                      <span style={{
                        color: "#637b8e",
                        fontSize: "13px",
                      }}>
                        <strong>{visibleEvents.length}</strong>
                        {" de "}
                        {history.events.length} movimentos
                      </span>

                      <div style={{
                        display: "flex",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}>
                        <button
                          type="button"
                          disabled={busy || !hasActiveFilters}
                          onClick={resetHistoryFilters}
                          style={{
                            padding: "9px 13px",
                            border: "1px solid #cbdde9",
                            borderRadius: "8px",
                            background: "#ffffff",
                            color: "#496276",
                            fontWeight: 750,
                            fontSize: "12px",
                          }}
                        >
                          Limpar filtros
                        </button>

                        <button
                          type="button"
                          disabled={
                            busy ||
                            !hasActiveFilters ||
                            visibleEvents.length === 0
                          }
                          onClick={() => printHistory(true)}
                          style={{
                            padding: "9px 13px",
                            border: "1px solid #cbdde9",
                            borderRadius: "8px",
                            background: "#edf8fe",
                            color: "#087fca",
                            fontWeight: 750,
                            fontSize: "12px",
                          }}
                        >
                          Imprimir resultados filtrados
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {history && !isLoadingHistory && (
                  history.pending_candidates.length > 0 ||
                  confirmedCandidateIds.length > 0
                ) && (
                  <div style={{
                    marginTop: "18px",
                    padding: "18px",
                    background: "#ffffff",
                    border: "1px solid #ead798",
                    borderRadius: "14px",
                  }}>
                    <div style={{
                      fontWeight: 800,
                      color: "#10233d",
                      marginBottom: "8px",
                    }}>
                      Associa&ccedil;&otilde;es manuais
                    </div>

                    <p style={{
                      fontSize: "12px",
                      color: "#637b8e",
                      lineHeight: 1.6,
                    }}>
                      Confirme a identidade do titular antes de
                      incluir qualquer c&oacute;digo adicional.
                      Estas altera&ccedil;&otilde;es s&atilde;o
                      tempor&aacute;rias e aplicam-se apenas
                      &agrave; consulta atual.
                    </p>

                    <div style={{
                      display: "grid",
                      gap: "10px",
                    }}>
                      {history.pending_candidates.map(
                        (candidate) => (
                          <div
                            key={candidate.candidate_id}
                            style={{
                              padding: "14px",
                              border: "1px solid #ead798",
                              background: "#fffdf4",
                              borderRadius: "10px",
                              minWidth: 0,
                            }}
                          >
                            <strong style={{
                              color: "#10233d",
                            }}>
                              {candidate.bank_reference_code}
                            </strong>

                            <div style={{
                              marginTop: "4px",
                              fontSize: "13px",
                              color: "#333333",
                            }}>
                              {candidate.holder_name}
                            </div>

                            <IbanDisplay
                              value={candidate.iban}
                              compact
                            />

                            <div style={{
                              marginTop: "8px",
                              color: "#8b6500",
                              fontSize: "12px",
                            }}>
                              {associationReasonLabel(
                                candidate.association_reason
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                confirmAssociation(candidate)
                              }
                              style={{
                                marginTop: "10px",
                                padding: "9px 13px",
                                border: "1px solid #ead798",
                                borderRadius: "8px",
                                background: "#fff8df",
                                color: "#8b6500",
                                fontSize: "12px",
                                fontWeight: 800,
                                cursor: "pointer",
                              }}
                            >
                              Confirmar e incluir
                            </button>
                          </div>
                        )
                      )}

                      {history.associated_candidates
                        .filter(
                          (candidate) =>
                            candidate.association_reason ===
                              "manual_confirmation"
                        )
                        .map((candidate) => (
                          <div
                            key={candidate.candidate_id}
                            style={{
                              padding: "14px",
                              border: "1px solid #c7e7d0",
                              background: "#f4fbf6",
                              borderRadius: "10px",
                            }}
                          >
                            <strong>
                              {candidate.bank_reference_code}
                            </strong>

                            <div style={{
                              marginTop: "4px",
                              fontSize: "13px",
                            }}>
                              {candidate.holder_name}
                            </div>

                            <IbanDisplay
                              value={candidate.iban}
                              compact
                            />

                            <div style={{
                              marginTop: "8px",
                              color: "#217a3d",
                              fontSize: "12px",
                            }}>
                              Inclu&iacute;do manualmente
                            </div>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                removeAssociation(
                                  candidate.candidate_id
                                )
                              }
                              style={{
                                marginTop: "10px",
                                padding: "9px 13px",
                                background: "#ffffff",
                                border: "1px solid #cbdde9",
                                borderRadius: "8px",
                                color: "#496276",
                                fontSize: "12px",
                                fontWeight: 800,
                              }}
                            >
                              Remover associa&ccedil;&atilde;o
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {isLoadingHistory && (
                  <div
                    style={{
                      marginTop: "18px",
                      padding: "28px",
                      textAlign: "center",
                      background: "#fafafa",
                      border: "1px solid #ececee",
                      borderRadius: "16px",
                      color: "#727780",
                      fontSize: "13px",
                      fontWeight: 700,
                    }}
                  >
                    A carregar histórico bancário...
                  </div>
                )}

                {!isLoadingHistory &&
                  history &&
                  visibleEvents.length === 0 && (
                    <div
                      style={{
                        marginTop: "18px",
                        padding: "28px",
                        textAlign: "center",
                        background: "#fafafa",
                        border: "1px solid #ececee",
                        borderRadius: "16px",
                        color: "#727780",
                        fontSize: "13px",
                      }}
                    >
                      {hasActiveFilters
                        ? "Nenhum movimento corresponde aos filtros selecionados."
                        : "N\u00e3o existem movimentos banc\u00e1rios neste per\u00edodo."}
                    </div>
                  )}

                {!isLoadingHistory &&
                  groupedEvents.map(([monthKey, events]) => {
                    const firstDate = new Date(
                      `${monthKey}-01T12:00:00`,
                    );

                    const monthLabel =
                      new Intl.DateTimeFormat("pt-PT", {
                        month: "long",
                        year: "numeric",
                      }).format(firstDate);

                    return (
                      <div
                        key={monthKey}
                        style={{
                          marginTop: "24px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "11px",
                            marginBottom: "12px",
                          }}
                        >
                          <div
                            style={{
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              background: "#168fd3",
                            }}
                          />

                          <h3
                            style={{
                              margin: 0,
                              color: "#262626",
                              fontSize: "15px",
                              fontWeight: 900,
                              textTransform: "capitalize",
                            }}
                          >
                            {monthLabel}
                          </h3>

                          <div
                            style={{
                              flex: 1,
                              height: "1px",
                              background: "#e6e6e8",
                            }}
                          />
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gap: "12px",
                          }}
                        >
                          {events.map((event) => {
                            const typeColors =
                              eventTypeColors(event);
                            const status =
                              statusColors(
                                event.reason_code,
                              );

                            return (
                              <article
                                key={event.event_id}
                                style={{
                                  padding: "19px 20px",
                                  background: "#ffffff",
                                  border: "1px solid #e4e5e8",
                                  borderRadius: "16px",
                                  boxShadow:
                                    "0 7px 20px rgba(0, 0, 0, 0.035)",
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "flex-start",
                                    justifyContent:
                                      "space-between",
                                    gap: "18px",
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <div>
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems:
                                          "center",
                                        gap: "8px",
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <span
                                        style={{
                                          padding:
                                            "5px 9px",
                                          borderRadius:
                                            "999px",
                                          background:
                                            typeColors.background,
                                          color:
                                            typeColors.color,
                                          border: `1px solid ${typeColors.border}`,
                                          fontSize:
                                            "10px",
                                          fontWeight:
                                            900,
                                          textTransform:
                                            "uppercase",
                                          letterSpacing:
                                            "0.5px",
                                        }}
                                      >
                                        {eventTypeLabel(
                                          event,
                                        )}
                                      </span>

                                      <span
                                        style={{
                                          padding:
                                            "5px 9px",
                                          borderRadius:
                                            "999px",
                                          background:
                                            status.background,
                                          color:
                                            status.color,
                                          border: `1px solid ${status.border}`,
                                          fontSize:
                                            "10px",
                                          fontWeight:
                                            900,
                                        }}
                                      >
                                        {
                                          event.reason_code
                                        }
                                      </span>
                                    </div>

                                    <div
                                      style={{
                                        marginTop:
                                          "10px",
                                        display: "flex",
                                        alignItems:
                                          "baseline",
                                        gap: "11px",
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <strong
                                        style={{
                                          color:
                                            "#181818",
                                          fontSize:
                                            "19px",
                                        }}
                                      >
                                        {formatDate(
                                          event.event_date,
                                        )}
                                      </strong>

                                      <span
                                        style={{
                                          color:
                                            "#777d87",
                                          fontSize:
                                            "12px",
                                        }}
                                      >
                                        Ref. cobrança{" "}
                                        <strong
                                          style={{
                                            color:
                                              "#303030",
                                          }}
                                        >
                                          {event.collection_reference ||
                                            "—"}
                                        </strong>
                                      </span>
                                    </div>
                                  </div>

                                  <div
                                    style={{
                                      textAlign: "right",
                                    }}
                                  >
                                    <div
                                      style={{
                                        color:
                                          "#181818",
                                        fontSize:
                                          "20px",
                                        fontWeight:
                                          900,
                                      }}
                                    >
                                      {formatAmount(
                                        event.amount,
                                      )}
                                    </div>

                                    <div
                                      style={{
                                        marginTop:
                                          "3px",
                                        color:
                                          "#8a8f97",
                                        fontSize:
                                          "11px",
                                      }}
                                    >
                                      Código de envio{" "}
                                      {
                                        event.bank_reference_code
                                      }
                                    </div>
                                  </div>
                                </div>

                                <div
                                  style={{
                                    marginTop: "14px",
                                    padding:
                                      "12px 14px",
                                    background:
                                      event.reason_code === "0000"
                                        ? "#eaf8ee"
                                        : "#fff0f1",
                                    border:
                                      event.reason_code === "0000"
                                        ? "1px solid #bfe1c9"
                                        : "1px solid #f2c4c7",
                                    borderRadius:
                                      "11px",
                                    color:
                                      event.reason_code === "0000"
                                        ? "#24723d"
                                        : "#c90d18",
                                    fontSize:
                                      "12px",
                                    lineHeight: 1.5,
                                  }}
                                >
                                  {
                                    event.reason_description
                                  }
                                </div>

                                <div
                                  style={{
                                    display: "grid",
                                    gridTemplateColumns:
                                      "repeat(auto-fit, minmax(220px, 1fr))",
                                    gap: "9px",
                                    marginTop: "13px",
                                  }}
                                >
                                  <div
                                    style={{
                                      padding:
                                        "10px 12px",
                                      border:
                                        "1px solid #ececef",
                                      borderRadius:
                                        "10px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        color:
                                          "#969aa2",
                                        fontSize:
                                          "10px",
                                        textTransform:
                                          "uppercase",
                                        fontWeight:
                                          800,
                                      }}
                                    >
                                      Nome do titular
                                    </div>
                                    <div
                                      style={{
                                        marginTop:
                                          "4px",
                                        color:
                                          "#303030",
                                        fontSize:
                                          "12px",
                                        fontWeight:
                                          750,
                                      }}
                                    >
                                      {
                                        event.holder_name
                                      }
                                    </div>
                                  </div>

                                  <div
                                    style={{
                                      padding:
                                        "10px 12px",
                                      border:
                                        "1px solid #ececef",
                                      borderRadius:
                                        "10px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        color:
                                          "#969aa2",
                                        fontSize:
                                          "10px",
                                        textTransform:
                                          "uppercase",
                                        fontWeight:
                                          800,
                                      }}
                                    >
                                      IBAN enviado
                                    </div>
                                    <div
                                      style={{
                                        marginTop:
                                          "4px",
                                        color:
                                          "#303030",
                                        fontSize:
                                          "12px",
                                        fontWeight:
                                          700,
                                        wordBreak:
                                          "break-all",
                                      }}
                                    >
                                      <IbanDisplay
                                        value={event.iban}
                                      />
                                      <CopyIbanButton
                                        value={event.iban}
                                        disabled={busy}
                                      />
                                    </div>
                                  </div>
                                </div>

                                {event.documents.length >
                                  0 && (
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems:
                                        "center",
                                      gap: "8px",
                                      marginTop:
                                        "15px",
                                      flexWrap:
                                        "wrap",
                                    }}
                                  >
                                    <span
                                      style={{
                                        marginRight:
                                          "2px",
                                        color:
                                          "#8a8f97",
                                        fontSize:
                                          "11px",
                                        fontWeight:
                                          800,
                                      }}
                                    >
                                      Documentos:
                                    </span>

                                    {uniqueDocumentsByType(
                                      event.documents,
                                    ).map(
                                      (document) => (
                                        <button
                                          key={`${event.event_id}-${document.file_id}`}
                                          type="button"
                                          onClick={() =>
                                            openDocument(
                                              document,
                                            )
                                          }
                                          style={{
                                            height:
                                              "34px",
                                            padding:
                                              "0 11px",
                                            border:
                                              "1px solid #dedfe3",
                                            borderRadius:
                                              "9px",
                                            background:
                                              "#ffffff",
                                            color:
                                              "#33363b",
                                            fontSize:
                                              "11px",
                                            fontWeight:
                                              800,
                                            cursor:
                                              "pointer",
                                          }}
                                          title={
                                            document.filename
                                          }
                                        >
                                          {documentLabel(
                                            document,
                                          )}
                                        </button>
                                      ),
                                    )}
                                  </div>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </section>
      </main>
    </AppLayout>
  );
}
