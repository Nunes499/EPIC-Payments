"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers3,
  Loader2,
  MessageSquareText,
  Printer,
  RefreshCw,
  SearchCheck,
} from "lucide-react";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  processCalendarFile,
  processRecoveryConsolidation,
  type ApiBankFileProcessing,
  type ApiBankMovement,
  type ApiRecoveryConsolidation,
} from "@/services/calendarFiles";

import type {
  CalendarFile,
  ProcessingSelection,
} from "./calendar-types";

import "./processing.css";
import "./processing-windows11.css";

import { useAuth } from "@/components/auth/AuthProvider";
import {
  decorateBankPdfReplica,
} from "./bankPdfReplica";


type ProcessingWorkspaceProps = {
  selection: ProcessingSelection | null;
  onClose: () => void;
};


type ProcessingFileState = {
  file: CalendarFile;
  loading: boolean;
  error: string | null;
  data: ApiBankFileProcessing | null;
};


type CalendarFileWithRecovery = CalendarFile & {
  fileCategory?: string;
  recoveryPart?: number | null;
  relatedFileId?: number | null;
};


type RecoveryStatus =
  | "RECUPERADA"
  | "NAO_PAGA";


type RecoveryResult =
  Omit<
    ApiBankMovement,
    "recovery_status"
  > & {
    recovery_status: RecoveryStatus;
    final_reason_code: string;
    final_reason_description: string;
    conclusion: string;
    source_file: "F1" | "F2";
  };


type BankPdfMovement = {
  collection_reference: string;
  adc_reference: string;
  debtor_name: string;
  debtor_iban: string;
  amount: number;
  reason_code: string;
  reason_description: string;
};


type BankPdfReport = {
  report_date: string;
  file_identification: string;
  file_total_amount: number;
  file_total_records: number;
  return_date: string;
  creditor_reference: string;
  return_type: string;
  creditor_name: string;
  creditor_iban: string;
  settlement_date: string;
  lot_identification: string;
  accepted_count: number;
  accepted_amount: number;
  rejected_count: number;
  rejected_amount: number;
  movements: BankPdfMovement[];
};


function getFileCategory(
  file: CalendarFile,
): string {
  return (
    file as CalendarFileWithRecovery
  ).fileCategory || "normal";
}


function getRecoveryPart(
  file: CalendarFile,
): number | null {
  return (
    file as CalendarFileWithRecovery
  ).recoveryPart ?? null;
}


function isRecoveryFile(
  file: CalendarFile,
): boolean {
  return getFileCategory(file) === "recovery";
}


function getFileIcon(
  file: CalendarFile,
) {
  if (file.type === "report") {
    return FileSpreadsheet;
  }

  if (isRecoveryFile(file)) {
    return RefreshCw;
  }

  return FileText;
}


function isAcceptedMovement(
  movement: ApiBankMovement,
): boolean {
  return movement.reason_code === "0000";
}


function isImportantRejectedCode(
  movement: ApiBankMovement,
): boolean {
  const code = (
    movement.reason_code || ""
  )
    .trim()
    .toUpperCase();

  return (
    code !== "" &&
    code !== "0000" &&
    code !== "AM04"
  );
}


function formatCurrency(
  value: string | number,
): string {
  const numericValue =
    typeof value === "number"
      ? value
      : Number(value);

  if (Number.isNaN(numericValue)) {
    return "—";
  }

  return new Intl.NumberFormat(
    "pt-PT",
    {
      style: "currency",
      currency: "EUR",
    },
  ).format(numericValue);
}


function formatDate(
  value: string | null,
): string {
  if (!value) {
    return "—";
  }

  const parts = value.split("-");

  if (parts.length !== 3) {
    return value;
  }

  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}


function formatDateTime(
  value: Date | null,
): string {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat(
    "pt-PT",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  ).format(value);
}


function escapeHtml(
  value: string | number | null | undefined,
): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}


function formatBankDate(
  value: string | null | undefined,
): string {
  if (!value) {
    return "—";
  }

  const clean = value.slice(0, 10);
  const parts = clean.split("-");

  if (parts.length !== 3) {
    return value;
  }

  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}


function formatBankNumber(
  value: number,
): string {
  const fixed = value.toFixed(2);
  const [integerPart, decimalPart] =
    fixed.split(".");

  const groupedInteger =
    integerPart.replace(
      /\B(?=(\d{3})+(?!\d))/g,
      ".",
    );

  return `${groupedInteger},${decimalPart}`;
}


function formatBankEuro(
  value: number,
): string {
  return `${formatBankNumber(value)} EUR`;
}


function formatBankTableEuro(
  value: number,
): string {
  return `${formatBankNumber(value)} €`;
}


function elementChildrenByLocalName(
  parent: Element | Document,
  localName: string,
): Element[] {
  return Array.from(
    parent.getElementsByTagName("*"),
  ).filter(
    (element) =>
      element.localName === localName,
  );
}


function firstDirectDescendantText(
  parent: Element | Document,
  localName: string,
): string {
  const element =
    elementChildrenByLocalName(
      parent,
      localName,
    )[0];

  return element?.textContent?.trim() || "";
}


function firstTextAlongPath(
  parent: Element,
  path: string[],
): string {
  let current: Element | null = parent;

  for (const localName of path) {
    if (!current) {
      return "";
    }

    current =
      Array.from(
        current.children,
      ).find(
        (child) =>
          child.localName === localName,
      ) || null;
  }

  return current?.textContent?.trim() || "";
}


function getReturnTypeFromXml(
  xml: Document,
): string {
  const proprietaryCodes =
    elementChildrenByLocalName(
      xml,
      "Prtry",
    ).map(
      (element) =>
        element.textContent
          ?.trim()
          .toUpperCase() || "",
    );

  if (
    proprietaryCodes.includes("M009") ||
    proprietaryCodes.includes("L002")
  ) {
    return "Retorno - Devoluções/Reembolsos";
  }

  return "Retorno - Rejeições";
}


function buildBankPdfReport(
  xmlText: string,
  processedData: ApiBankFileProcessing,
): BankPdfReport {
  const parser = new DOMParser();
  const xml =
    parser.parseFromString(
      xmlText,
      "application/xml",
    );

  if (
    xml.getElementsByTagName(
      "parsererror",
    ).length > 0
  ) {
    throw new Error(
      "Não foi possível interpretar o XML para gerar o PDF.",
    );
  }

  const groupHeader =
    elementChildrenByLocalName(
      xml,
      "GrpHdr",
    )[0];

  const originalGroup =
    elementChildrenByLocalName(
      xml,
      "OrgnlGrpInfAndSts",
    )[0];

  const paymentGroup =
    elementChildrenByLocalName(
      xml,
      "OrgnlPmtInfAndSts",
    )[0];

  const reportDateRaw =
    groupHeader
      ? firstDirectDescendantText(
          groupHeader,
          "CreDtTm",
        )
      : "";

  const fileIdentification =
    originalGroup
      ? firstDirectDescendantText(
          originalGroup,
          "OrgnlMsgId",
        )
      : "";

  const lotIdentification =
    paymentGroup
      ? firstDirectDescendantText(
          paymentGroup,
          "OrgnlPmtInfId",
        )
      : fileIdentification;

  const fileTotalRecords =
    Number(
      originalGroup
        ? firstDirectDescendantText(
            originalGroup,
            "OrgnlNbOfTxs",
          )
        : 0,
    ) || 0;

  const fileTotalAmount =
    Number(
      originalGroup
        ? firstDirectDescendantText(
            originalGroup,
            "OrgnlCtrlSum",
          )
        : 0,
    ) || 0;

  const processedReasonMap =
    new Map<string, string>();

  for (
    const movement
    of processedData.movements
  ) {
    const key = [
      movement.original_member_reference || "",
      String(
        Number(
          movement.amount || 0,
        ).toFixed(2),
      ),
      (
        movement.reason_code || ""
      ).toUpperCase(),
    ].join("|");

    if (
      movement.reason_description &&
      !processedReasonMap.has(key)
    ) {
      processedReasonMap.set(
        key,
        movement.reason_description,
      );
    }
  }

  const transactionElements =
    elementChildrenByLocalName(
      xml,
      "TxInfAndSts",
    );

  const movements: BankPdfMovement[] =
    transactionElements.map(
      (transaction) => {
        const originalTxRef =
          Array.from(
            transaction.children,
          ).find(
            (child) =>
              child.localName ===
              "OrgnlTxRef",
          );

        const reasonCode =
          (
            firstTextAlongPath(
              transaction,
              [
                "StsRsnInf",
                "Rsn",
                "Cd",
              ],
            ) ||
            firstTextAlongPath(
              transaction,
              [
                "StsRsnInf",
                "Rsn",
                "Prtry",
              ],
            )
          )
            .trim()
            .toUpperCase();

        const collectionReference =
          firstDirectDescendantText(
            transaction,
            "OrgnlEndToEndId",
          );

        const adcReference =
          originalTxRef
            ? firstTextAlongPath(
                originalTxRef,
                [
                  "MndtRltdInf",
                  "MndtId",
                ],
              )
            : "";

        const debtorName =
          originalTxRef
            ? firstTextAlongPath(
                originalTxRef,
                [
                  "Dbtr",
                  "Pty",
                  "Nm",
                ],
              )
            : "";

        const debtorIban =
          originalTxRef
            ? firstTextAlongPath(
                originalTxRef,
                [
                  "DbtrAcct",
                  "Id",
                  "IBAN",
                ],
              )
            : "";

        const amount =
          Number(
            originalTxRef
              ? firstTextAlongPath(
                  originalTxRef,
                  [
                    "Amt",
                    "InstdAmt",
                  ],
                )
              : 0,
          ) || 0;

        const reasonKey = [
          adcReference,
          amount.toFixed(2),
          reasonCode,
        ].join("|");

        const processedReasonDescription =
          processedReasonMap.get(
            reasonKey,
          ) || "";

        const reasonDescription =
          reasonCode === "0000"
            ? "Normal; lançamento executado; relação de dados válida"
            : reasonCode === "AM04"
              ? "Insuficiência de fundos"
              : (
                  processedReasonDescription ||
                  "Rejeição bancária"
                );

        return {
          collection_reference:
            collectionReference,
          adc_reference:
            adcReference,
          debtor_name:
            debtorName,
          debtor_iban:
            debtorIban,
          amount,
          reason_code:
            reasonCode,
          reason_description:
            reasonDescription,
        };
      },
    );

  const firstTxRef =
    transactionElements.length > 0
      ? Array.from(
          transactionElements[0]
            .children,
        ).find(
          (child) =>
            child.localName ===
            "OrgnlTxRef",
        )
      : undefined;

  const creditorReference =
    firstTxRef
      ? firstTextAlongPath(
          firstTxRef,
          [
            "CdtrSchmeId",
            "Id",
            "PrvtId",
            "Othr",
            "Id",
          ],
        )
      : "";

  const creditorName =
    firstTxRef
      ? firstTextAlongPath(
          firstTxRef,
          [
            "Cdtr",
            "Pty",
            "Nm",
          ],
        )
      : "";

  const creditorIban =
    firstTxRef
      ? firstTextAlongPath(
          firstTxRef,
          [
            "CdtrAcct",
            "Id",
            "IBAN",
          ],
        )
      : "";

  const settlementDate =
    firstTxRef
      ? firstDirectDescendantText(
          firstTxRef,
          "ReqdColltnDt",
        )
      : "";

  const accepted =
    movements.filter(
      (movement) =>
        movement.reason_code === "0000",
    );

  const rejected =
    movements.filter(
      (movement) =>
        movement.reason_code !== "0000",
    );

  return {
    report_date:
      formatBankDate(
        reportDateRaw,
      ),
    file_identification:
      fileIdentification,
    file_total_amount:
      fileTotalAmount,
    file_total_records:
      fileTotalRecords ||
      movements.length,
    return_date:
      formatBankDate(
        reportDateRaw,
      ),
    creditor_reference:
      creditorReference,
    return_type:
      getReturnTypeFromXml(xml),
    creditor_name:
      creditorName,
    creditor_iban:
      creditorIban,
    settlement_date:
      formatBankDate(
        settlementDate,
      ),
    lot_identification:
      lotIdentification ||
      fileIdentification,
    accepted_count:
      accepted.length,
    accepted_amount:
      accepted.reduce(
        (sum, movement) =>
          sum + movement.amount,
        0,
      ),
    rejected_count:
      rejected.length,
    rejected_amount:
      rejected.reduce(
        (sum, movement) =>
          sum + movement.amount,
        0,
      ),
    movements,
  };
}


function paginateBankMovements(
  movements: BankPdfMovement[],
): BankPdfMovement[][] {
  if (movements.length === 0) {
    return [[]];
  }

  const pages: BankPdfMovement[][] = [];
  let index = 0;

  /*
   * O PDF real do banco usa uma primeira página
   * com cabeçalho completo e cerca de 12 movimentos.
   * As páginas seguintes usam praticamente toda a
   * folha e apresentam cerca de 27 movimentos.
   */
  pages.push(
    movements.slice(
      index,
      index + 12,
    ),
  );
  index += 12;

  while (index < movements.length) {
    pages.push(
      movements.slice(
        index,
        index + 27,
      ),
    );
    index += 27;
  }

  return pages;
}


function getReturnOrigin(
  movement: RecoveryResult,
): {
  label: string;
  description: string;
} {
  if (movement.source_file === "F1") {
    return {
      label:
        "Devolução identificada no Ficheiro 1 (F1)",
      description:
        "A cobrança já constava como devolvida no Ficheiro 1.",
    };
  }

  return {
    label:
      "Devolução identificada no Ficheiro 2 (F2)",
    description:
      "A devolução foi registada no Ficheiro 2 após a tentativa de recuperação.",
  };
}


function ReasonCodeTooltip({
  code,
  description,
  accepted,
}: {
  code: string;
  description: string;
  accepted: boolean;
}) {
  const safeDescription =
    description.trim() ||
    "Sem descrição disponível.";

  return (
    <span className="processing-code-tooltip">
      <span
        className={[
          "processing-reason-badge",
          accepted
            ? "processing-reason-badge-accepted"
            : "processing-reason-badge-rejected",
        ].join(" ")}
        tabIndex={0}
        aria-label={`${code}: ${safeDescription}`}
      >
        {code || "—"}
      </span>

      <span
        className="processing-code-tooltip-popover"
        role="tooltip"
      >
        <span className="processing-code-tooltip-brand">
          EPIC PAYMENTS
        </span>

        <strong>
          {code || "Código"}
        </strong>

        <span>
          {safeDescription}
        </span>
      </span>
    </span>
  );
}


function mapRecoveryConsolidationResults(
  consolidation: ApiRecoveryConsolidation,
): RecoveryResult[] {
  if (!consolidation.recovery_pair_complete) {
    throw new Error(
      "A conciliação final exige os dois ficheiros de recuperação: F1 e F2.",
    );
  }

  return consolidation.movements.map(
    (movement) => {
      const backendStatus =
        movement.recovery_status;

      if (
        backendStatus ===
        "RECUPERADA_COM_SUCESSO"
      ) {
        return {
          ...movement,
          recovery_status: "RECUPERADA",
          final_reason_code: "0000",
          final_reason_description:
            "Recuperada com sucesso",
          conclusion:
            "Pago / recuperado — aceite no Ficheiro 1 e não devolvido no Ficheiro 2",
          source_file: "F1",
        };
      }

      if (backendStatus === "NAO_PAGA") {
        const f1Code =
          (
            movement.recovery_f1_reason_code ||
            ""
          )
            .trim()
            .toUpperCase();

        const cameFromF2 =
          f1Code === "0000" &&
          Boolean(
            movement.recovery_f2_reason_code,
          );

        const finalCode =
          cameFromF2
            ? (
                movement.recovery_f2_reason_code ||
                movement.reason_code ||
                ""
              )
            : (
                movement.recovery_f1_reason_code ||
                movement.reason_code ||
                ""
              );

        const finalDescription =
          cameFromF2
            ? (
                movement.recovery_f2_reason_description ||
                movement.reason_description ||
                ""
              )
            : (
                movement.recovery_f1_reason_description ||
                movement.reason_description ||
                ""
              );

        return {
          ...movement,
          reason_code: finalCode,
          reason_description:
            finalDescription,
          recovery_status: "NAO_PAGA",
          final_reason_code: finalCode,
          final_reason_description:
            finalDescription,
          conclusion:
            cameFromF2
              ? "Não pago — aceite no Ficheiro 1, mas devolvido no Ficheiro 2"
              : "Não pago — já rejeitado no Ficheiro 1",
          source_file:
            cameFromF2
              ? "F2"
              : "F1",
        };
      }

      throw new Error(
        "A recuperação ainda não possui um resultado final válido.",
      );
    },
  );
}

export default function ProcessingWorkspace({
  selection,
  onClose,
}: ProcessingWorkspaceProps) {
  const { user } = useAuth();
  const [
    fileStates,
    setFileStates,
  ] = useState<ProcessingFileState[]>([]);

  const [
    showOnlyUnpaid,
    setShowOnlyUnpaid,
  ] = useState(false);

  const [
    recoveryResults,
    setRecoveryResults,
  ] = useState<RecoveryResult[] | null>(
    null,
  );


  const [
    printReady,
    setPrintReady,
  ] = useState(false);


  const [
    reportGeneratedAt,
    setReportGeneratedAt,
  ] = useState<Date | null>(null);

  const generatedBy =
    user?.name?.trim() ||
    user?.username?.trim() ||
    "Utilizador EPIC";


  useEffect(() => {
    if (!selection) {
      return;
    }

    const html =
      document.documentElement;

    const body =
      document.body;

    const previousHtmlOverflow =
      html.style.overflow;

    const previousBodyOverflow =
      body.style.overflow;

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

    return () => {
      html.style.overflow =
        previousHtmlOverflow;

      body.style.overflow =
        previousBodyOverflow;
    };
  }, [selection]);


  useEffect(() => {
    if (!selection) {
      setFileStates([]);
      setShowOnlyUnpaid(false);
      setRecoveryResults(null);
      setPrintReady(false);
      setReportGeneratedAt(null);
      return;
    }

    setShowOnlyUnpaid(false);
    setRecoveryResults(null);
    setPrintReady(false);
    setReportGeneratedAt(null);

    const initialStates =
      selection.files.map(
        (file) => ({
          file,
          loading:
            file.type === "xml" ||
            file.type === "pdf",
          error: null,
          data: null,
        }),
      );

    setFileStates(initialStates);

    let cancelled = false;

    async function loadFiles() {
      const results =
        await Promise.all(
          selection!.files.map(
            async (file) => {
              if (
                file.type !== "xml" &&
                file.type !== "pdf"
              ) {
                return {
                  file,
                  loading: false,
                  error:
                    "Este formato ainda não pode ser processado.",
                  data: null,
                } satisfies ProcessingFileState;
              }

              try {
                const data =
                  await processCalendarFile(
                    file.id,
                  );

                return {
                  file,
                  loading: false,
                  error: null,
                  data,
                } satisfies ProcessingFileState;
              } catch (error) {
                return {
                  file,
                  loading: false,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível processar o ficheiro.",
                  data: null,
                } satisfies ProcessingFileState;
              }
            },
          ),
        );

      if (!cancelled) {
        setFileStates(results);
      }
    }

    void loadFiles();

    return () => {
      cancelled = true;
    };
  }, [selection]);


  const totals =
    useMemo(() => {
      const uniqueMovements =
        new Map<string, ApiBankMovement>();

      for (const item of fileStates) {
        if (!item.data) {
          continue;
        }

        for (
          const movement
          of item.data.movements
        ) {
          /*
           * Evita contar duas vezes o mesmo movimento
           * quando o banco envia o mesmo lote em PDF + XML.
           * Mantemos os dados originais do movimento.
           */
          const key = [
            movement.original_member_reference || "",
            movement.name || "",
            String(movement.amount || ""),
            movement.reason_code || "",
            movement.collection_date || "",
          ].join("|");

          if (!uniqueMovements.has(key)) {
            uniqueMovements.set(
              key,
              movement,
            );
          }
        }
      }

      const movements =
        Array.from(
          uniqueMovements.values(),
        );

      const accepted =
        movements.filter(
          isAcceptedMovement,
        );

      const rejected =
        movements.filter(
          (movement) =>
            !isAcceptedMovement(
              movement,
            ),
        );

      const amount =
        movements.reduce(
          (total, movement) =>
            total +
            Number(
              movement.amount || 0,
            ),
          0,
        );

      const acceptedAmount =
        accepted.reduce(
          (total, movement) =>
            total +
            Number(
              movement.amount || 0,
            ),
          0,
        );

      const rejectedAmount =
        rejected.reduce(
          (total, movement) =>
            total +
            Number(
              movement.amount || 0,
            ),
          0,
        );

      return {
        movements: movements.length,
        amount,
        accepted: accepted.length,
        acceptedAmount,
        rejected: rejected.length,
        rejectedAmount,
      };
    }, [fileStates]);


  if (!selection) {
    return null;
  }

  const selectedDate =
    selection.date;


  const recoveryFiles =
    selection.files.filter(
      (file) => isRecoveryFile(file),
    );

  const isRecoverySelection =
    recoveryFiles.length > 0 &&
    recoveryFiles.length ===
      selection.files.length;

  const pdfCount =
    selection.files.filter(
      (file) =>
        file.type === "pdf" &&
        !isRecoveryFile(file),
    ).length;

  const xmlCount =
    selection.files.filter(
      (file) =>
        file.type === "xml",
    ).length;

  const hasLoadedMovements =
    totals.movements > 0;

  const communicationSourceState =
    fileStates.find(
      (state) =>
        state.file.type === "xml" &&
        !isRecoveryFile(state.file) &&
        Boolean(state.data) &&
        !state.loading &&
        !state.error,
    ) ??
    fileStates.find(
      (state) =>
        !isRecoveryFile(state.file) &&
        Boolean(state.data) &&
        !state.loading &&
        !state.error,
    );

  const communicationUnpaidCount =
    communicationSourceState?.data?.movements.filter(
      (movement) =>
        movement.reason_code !== "0000",
    ).length ?? 0;

  function handleOpenCommunication() {
  if (!communicationSourceState) {
    return;
  }

  const params =
    new URLSearchParams({
      fileId: String(
        communicationSourceState.file.id,
      ),
      date: selectedDate,
    });

  const communicationUrl =
    `/comunicacao?${params.toString()}`;

  const popupWidth = Math.min(
    1280,
    Math.max(
      1050,
      window.screen.availWidth - 180,
    ),
  );

  const popupHeight = Math.min(
    820,
    Math.max(
      680,
      window.screen.availHeight - 140,
    ),
  );

  const popupLeft = Math.max(
    20,
    Math.round(
      (window.screen.availWidth - popupWidth) / 2,
    ),
  );

  const popupTop = Math.max(
    20,
    Math.round(
      (window.screen.availHeight - popupHeight) / 2,
    ),
  );

  const communicationWindow =
    window.open(
      communicationUrl,
      `epicCommunication${communicationSourceState.file.id}`,
      [
        "popup=yes",
        `width=${popupWidth}`,
        `height=${popupHeight}`,
        `left=${popupLeft}`,
        `top=${popupTop}`,
        "resizable=yes",
        "scrollbars=yes",
      ].join(","),
    );

  if (communicationWindow) {
    communicationWindow.focus();
    return;
  }

  window.open(
    communicationUrl,
    "_blank",
  );
}

  const f1State =
    fileStates.find(
      (state) =>
        isRecoveryFile(state.file) &&
        getRecoveryPart(state.file) === 1,
    );

  const f2State =
    fileStates.find(
      (state) =>
        isRecoveryFile(state.file) &&
        getRecoveryPart(state.file) === 2,
    );

  const recoveryPairReady =
    Boolean(
      f1State?.data &&
      f2State?.data &&
      !f1State.loading &&
      !f2State.loading &&
      !f1State.error &&
      !f2State.error,
    );

  const isRecoveryXmlPair =
    f1State?.file.type === "xml" &&
    f2State?.file.type === "xml";

  const unpaidRecoveryResults =
    recoveryResults?.filter(
      (movement) =>
        movement.recovery_status ===
        "NAO_PAGA",
    ) ?? [];

  const recoveredCount =
    recoveryResults?.filter(
      (movement) =>
        movement.recovery_status ===
        "RECUPERADA",
    ).length ?? 0;

  const unpaidCount =
    unpaidRecoveryResults.length;

  const unpaidAmount =
    unpaidRecoveryResults.reduce(
      (total, movement) =>
        total + Number(movement.amount),
      0,
    );


  const recoveryBaseMovements =
    f1State?.data?.movements ?? [];

  const recoveryBaseAccepted =
    recoveryBaseMovements.filter(
      isAcceptedMovement,
    );

  const recoveryBaseRejected =
    recoveryBaseMovements.filter(
      (movement) =>
        !isAcceptedMovement(movement),
    );

  const recoveryFinalAccepted =
    recoveryResults?.filter(
      (movement) =>
        movement.recovery_status ===
        "RECUPERADA",
    ) ?? [];

  const recoveryFinalRejected =
    recoveryResults?.filter(
      (movement) =>
        movement.recovery_status ===
        "NAO_PAGA",
    ) ?? [];

  const recoverySummaryTotals =
    recoveryResults
      ? {
          movements:
            recoveryResults.length,
          amount:
            recoveryResults.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
          accepted:
            recoveryFinalAccepted.length,
          acceptedAmount:
            recoveryFinalAccepted.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
          rejected:
            recoveryFinalRejected.length,
          rejectedAmount:
            recoveryFinalRejected.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
        }
      : {
          movements:
            recoveryBaseMovements.length,
          amount:
            recoveryBaseMovements.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
          accepted:
            recoveryBaseAccepted.length,
          acceptedAmount:
            recoveryBaseAccepted.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
          rejected:
            recoveryBaseRejected.length,
          rejectedAmount:
            recoveryBaseRejected.reduce(
              (sum, movement) =>
                sum +
                Number(
                  movement.amount || 0,
                ),
              0,
            ),
        };

  const displayTotals =
    isRecoverySelection
      ? recoverySummaryTotals
      : totals;

  const hasLoadedDisplayMovements =
    displayTotals.movements > 0;


  async function handleGenerateBankPdf(
    state: ProcessingFileState,
    existingWindow?: Window | null,
  ) {
    if (
      !state.data ||
      state.file.type !== "xml"
    ) {
      return;
    }

    const printWindow =
      existingWindow ??
      window.open(
        "",
        "_blank",
        "width=1000,height=760",
      );

    if (!printWindow) {
      window.alert(
        "O navegador bloqueou a janela do PDF. Permita pop-ups para o EPIC Payments e tente novamente.",
      );
      return;
    }

    printWindow.document.open();
    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>A preparar PDF bancário...</title>
          <style>
            body {
              margin: 0;
              display: grid;
              min-height: 100vh;
              place-items: center;
              background: #f4f4f4;
              font-family: Arial, Helvetica, sans-serif;
              color: #111;
            }
            .loading {
              padding: 24px 30px;
              border: 1px solid #ddd;
              border-radius: 10px;
              background: white;
              font-size: 14px;
              font-weight: 700;
              box-shadow: 0 12px 30px rgba(0,0,0,.08);
            }
          </style>
        </head>
        <body>
          <div class="loading">
            A preparar o PDF no formato bancário...
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();

    try {
      const response =
        await fetch(
          `/api/backend/files/${state.file.id}/download`,
          {
            method: "GET",
            cache: "no-store",
          },
        );

      if (!response.ok) {
        throw new Error(
          "Não foi possível obter o XML original.",
        );
      }

      const xmlText =
        await response.text();

      const report =
        buildBankPdfReport(
          xmlText,
          state.data,
        );

      const pages =
        paginateBankMovements(
          report.movements,
        );

      const totalPages =
        pages.length;

      const tableHeader = `
        <thead>
          <tr>
            <th class="col-ref">
              Referência da<br />Cobrança
            </th>
            <th class="col-adc">
              Referência da<br />ADC
            </th>
            <th class="col-name">
              Nome do Devedor
            </th>
            <th class="col-iban">
              IBAN do Devedor
            </th>
            <th class="col-amount">
              Montante
            </th>
            <th class="col-code">
              Código de retorno
            </th>
          </tr>
        </thead>
      `;

      const renderRows = (
        rows: BankPdfMovement[],
      ) =>
        rows.map(
          (movement) => `
            <tr>
              <td class="center">
                ${escapeHtml(
                  movement.collection_reference,
                )}
              </td>
              <td>
                ${escapeHtml(
                  movement.adc_reference,
                )}
              </td>
              <td>
                ${escapeHtml(
                  movement.debtor_name,
                )}
              </td>
              <td class="iban">
                ${escapeHtml(
                  movement.debtor_iban,
                )}
              </td>
              <td class="amount">
                ${escapeHtml(
                  formatBankTableEuro(
                    movement.amount,
                  ),
                )}
              </td>
              <td class="return-code">
                ${escapeHtml(
                  movement.reason_code,
                )}
                -
                ${escapeHtml(
                  movement.reason_description,
                )}
              </td>
            </tr>
          `,
        ).join("");

      const renderPage = (
        rows: BankPdfMovement[],
        pageNumber: number,
      ) => {
        const firstPage =
          pageNumber === 1;

        return `
          <section class="bank-page">
            ${
              firstPage
                ? `
                  <div class="report-date">
                    Data de Emissão do Relatório:&nbsp;
                    ${escapeHtml(
                      report.report_date,
                    )}
                  </div>

                  <div class="epic-logo-wrap">
                    <img
                      src="${window.location.origin}/branding/logo-epic-payments-dark.png"
                      alt="EPIC Payments"
                    />
                  </div>

                  <h1>
                    Detalhe do Retorno do Ficheiro de Cobranças
                  </h1>

                  <div class="first-info">
                    <div>
                      Identificação do Ficheiro:<strong>${escapeHtml(
                        report.file_identification,
                      )}</strong>
                    </div>
                    <div>
                      Nº Total de Registos de Ficheiro:<strong>${report.file_total_records}</strong>
                    </div>
                    <div>
                      Montante Total do Ficheiro:<strong>${escapeHtml(
                        formatBankEuro(
                          report.file_total_amount,
                        ),
                      )}</strong>
                    </div>
                    <div>
                      Data de Emissão do Retorno:<strong>${escapeHtml(
                        report.return_date,
                      )}</strong>
                    </div>
                  </div>

                  <div class="bank-rule"></div>

                  <div class="second-info">
                    <div>
                      Tipo de Retorno:
                      <strong>${escapeHtml(
                        report.return_type,
                      )}</strong>
                    </div>
                    <div>
                      Referência da Entidade Credora:
                      <strong>${escapeHtml(
                        report.creditor_reference,
                      )}</strong>
                    </div>
                    <div>
                      Nome do Credor:
                      <strong>${escapeHtml(
                        report.creditor_name,
                      )}</strong>
                    </div>
                    <div>
                      IBAN do Credor:
                      <strong>${escapeHtml(
                        report.creditor_iban,
                      )}</strong>
                    </div>
                    <div>
                      Identificação do Lote:
                      <strong>${escapeHtml(
                        report.lot_identification,
                      )}</strong>
                    </div>
                    <div>
                      Data de Liquidação:
                      <strong>${escapeHtml(
                        report.settlement_date,
                      )}</strong>
                    </div>
                    <div>
                      Nº Total de Registos:
                      <strong>${report.movements.length}</strong>
                    </div>
                    <div>
                      Montante Total do Lote:
                      <strong>${escapeHtml(
                        formatBankEuro(
                          report.file_total_amount,
                        ),
                      )}</strong>
                    </div>
                    <div>
                      Cobranças Aceites*:
                      <strong>${report.accepted_count}</strong>
                    </div>
                    <div>
                      Montante de Cobranças Aceites:
                      <strong>${escapeHtml(
                        formatBankEuro(
                          report.accepted_amount,
                        ),
                      )}</strong>
                    </div>
                    <div>
                      Total de Cobranças Rejeitadas:
                      <strong>${report.rejected_count}</strong>
                    </div>
                    <div>
                      Montante de Cobranças Rejeitadas:
                      <strong>${escapeHtml(
                        formatBankEuro(
                          report.rejected_amount,
                        ),
                      )}</strong>
                    </div>
                  </div>

                  <div class="bank-note">
                    *Podem ocorrer devoluções/reembolsos de cobranças nas 8 semanas seguintes à data de liquidação.
                  </div>
                `
                : ""
            }

            <table
              class="${
                firstPage
                  ? "bank-table first-page-table"
                  : "bank-table"
              }"
            >
              ${tableHeader}
              <tbody>
                ${renderRows(rows)}
              </tbody>
            </table>

            <div class="page-number">
              Pág. ${pageNumber} de ${totalPages}
            </div>
          </section>
        `;
      };

      const pagesHtml =
        pages.map(
          (rows, index) =>
            renderPage(
              rows,
              index + 1,
            ),
        ).join("");

      const html = `
        <!doctype html>
        <html lang="pt">
          <head>
            <meta charset="utf-8" />
            <title>
              Detalhe do Retorno - ${escapeHtml(
                report.file_identification,
              )}
            </title>

            <style>
              * {
                box-sizing: border-box;
              }

              @page {
                size: A4 portrait;
                margin: 0;
              }

              html,
              body {
                margin: 0;
                padding: 0;
                background: #d9d9d9;
                color: #000;
                font-family: Arial, Helvetica, sans-serif;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }

              .toolbar {
                position: sticky;
                top: 0;
                z-index: 50;
                display: flex;
                justify-content: center;
                gap: 10px;
                padding: 12px;
                border-bottom: 1px solid #c5c5c5;
                background: rgba(245,245,245,.97);
              }

              .toolbar button {
                min-height: 38px;
                border: 1px solid #222;
                border-radius: 6px;
                background: #111;
                padding: 0 17px;
                color: #fff;
                font-size: 12px;
                font-weight: 800;
                cursor: pointer;
              }

              .document {
                padding: 16px 0 24px;
              }

              .bank-page {
                position: relative;
                width: 210mm;
                height: 297mm;
                margin: 0 auto 14px;
                overflow: hidden;
                background: #fff;
                padding: 0;
                box-shadow:
                  0 3px 18px
                  rgba(0,0,0,.16);
                page-break-after: always;
                break-after: page;
              }

              .bank-page:last-child {
                page-break-after: auto;
                break-after: auto;
              }

              /*
               * Medidas afinadas contra o PDF real do banco.
               * A única diferença pretendida é o logótipo EPIC Payments.
               */
              /*
               * Cabeçalho alinhado pelo PDF original do banco.
               * O conteúdo bancário mantém a posição original;
               * o logótipo EPIC é acrescentado apenas na margem
               * superior direita, sem empurrar o restante layout.
               */
              .report-date {
                position: absolute;
                top: 3.1mm;
                right: 47mm;
                margin: 0;
                text-align: right;
                font-size: 6.85pt;
                line-height: 1;
                font-weight: 400;
                white-space: nowrap;
              }

              .epic-logo-wrap {
                position: absolute;
                top: 3.1mm;
                right: 8.5mm;
                width: 34mm;
                height: 12mm;
                display: flex;
                align-items: flex-start;
                justify-content: flex-end;
                margin: 0;
                pointer-events: none;
              }

              .epic-logo-wrap img {
                width: 34mm;
                height: auto;
                max-height: 12mm;
                object-fit: contain;
                object-position: right top;
              }

              h1 {
                position: absolute;
                top: 12.8mm;
                left: 0;
                right: 0;
                margin: 0;
                text-align: center;
                font-size: 15.8pt;
                line-height: 1.04;
                font-weight: 400;
              }

              .first-info {
                position: absolute;
                top: 27.0mm;
                left: 0;
                right: 0;
                margin: 0;
                text-align: center;
                font-size: 7.65pt;
                line-height: 1.34;
                font-weight: 400;
              }

              .first-info strong,
              .second-info strong {
                font-weight: 400;
              }

              .bank-rule {
                position: absolute;
                top: 53.2mm;
                left: 8.9mm;
                width: 192mm;
                height: 0;
                margin: 0;
                border-top:
                  0.22mm solid
                  #202020;
              }

              .second-info {
                position: absolute;
                top: 60.3mm;
                left: 0;
                right: 0;
                margin: 0;
                text-align: center;
                font-size: 7.85pt;
                line-height: 1.50;
                font-weight: 400;
              }

              .bank-note {
                position: absolute;
                top: 124.9mm;
                left: 8.8mm;
                right: 2mm;
                margin: 0;
                text-align: left;
                font-size: 7.15pt;
                line-height: 1.08;
                font-weight: 400;
                white-space: nowrap;
              }

              .bank-table {
                position: absolute;
                top: 7.0mm;
                left: 7.0mm;
                width: 201mm;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: 6.55pt;
                line-height: 1.06;
              }

              .first-page-table {
                top: 136.0mm;
              }

              .bank-table th,
              .bank-table td {
                border:
                  0.20mm solid
                  #202020;
              }

              .bank-table th {
                height: 10.58mm;
                background: #b9d8ea;
                padding: 0.65mm 0.8mm;
                text-align: center;
                vertical-align: middle;
                font-size: 6.65pt;
                line-height: 1.04;
                font-weight: 400;
              }

              .bank-table td {
                height: 9.43mm;
                padding: 0.52mm 1.15mm;
                vertical-align: top;
                font-size: 6.45pt;
                line-height: 1.04;
                font-weight: 400;
                overflow: hidden;
              }

              .bank-table .col-ref {
                width: 14.00%;
              }

              .bank-table .col-adc {
                width: 12.32%;
              }

              .bank-table .col-name {
                width: 19.26%;
              }

              .bank-table .col-iban {
                width: 24.63%;
              }

              .bank-table .col-amount {
                width: 8.74%;
              }

              .bank-table .col-code {
                width: 21.05%;
              }

              .bank-table .center {
                text-align: center;
              }

              .bank-table .iban {
                font-size: 6.15pt;
                line-height: 1.04;
                white-space: nowrap;
              }

              .bank-table .amount {
                text-align: right;
                white-space: nowrap;
              }

              .bank-table .return-code {
                padding-left: 1.2mm;
                padding-right: 0.9mm;
                font-size: 6.20pt;
                line-height: 1.03;
                font-weight: 400;
              }

              .page-number {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 15.8mm;
                text-align: center;
                font-size: 7.35pt;
                line-height: 1;
                font-weight: 400;
              }

              @media print {
                html,
                body {
                  background: #fff;
                }

                .toolbar {
                  display: none !important;
                }

                .document {
                  padding: 0;
                }

                .bank-page {
                  margin: 0;
                  box-shadow: none;
                }
              }
            </style>
          </head>

          <body>
            <div class="toolbar">
              <button
                type="button"
                onclick="window.print()"
              >
                Guardar / Imprimir PDF
              </button>
            </div>

            <main class="document">
              ${pagesHtml}
            </main>
          </body>
        </html>
      `;

      printWindow.document.open();
printWindow.document.write(html);
printWindow.document.close();

const generatedAt =
  new Intl.DateTimeFormat(
    "pt-PT",
    {
      dateStyle: "short",
      timeStyle: "short",
    },
  ).format(new Date());

await decorateBankPdfReplica(
  printWindow.document,
  {
    generatedBy:
      user?.name?.trim() ||
      "Utilizador EPIC",

    generatedRole:
      user?.role === "admin"
        ? "Administrador"
        : "Colaborador",

    generatedAt,
  },
);

printWindow.focus();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o PDF.";

      printWindow.document.open();
      printWindow.document.write(`
        <!doctype html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Erro ao gerar PDF</title>
            <style>
              body {
                margin: 0;
                display: grid;
                min-height: 100vh;
                place-items: center;
                background: #f5f5f5;
                font-family: Arial, Helvetica, sans-serif;
              }
              .error {
                max-width: 620px;
                border: 1px solid #e0aeb2;
                border-radius: 10px;
                background: #fff;
                padding: 24px;
                color: #b4232f;
                font-weight: 700;
              }
            </style>
          </head>
          <body>
            <div class="error">
              ${escapeHtml(message)}
            </div>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  }


  async function handleGenerateRecoveryReplicas() {
    if (
      !f1State?.data ||
      !f2State?.data ||
      f1State.file.type !== "xml" ||
      f2State.file.type !== "xml"
    ) {
      return;
    }

    /*
     * Abrimos as duas janelas imediatamente no clique.
     * Assim o navegador reconhece ambas como resultado direto
     * da ação do utilizador e não bloqueia a segunda janela
     * enquanto os XML são obtidos/processados.
     */
    const f1Window =
      window.open(
        "",
        "_blank",
        "width=1000,height=760",
      );

    const f2Window =
      window.open(
        "",
        "_blank",
        "width=1000,height=760",
      );

    if (!f1Window || !f2Window) {
      f1Window?.close();
      f2Window?.close();

      window.alert(
        "O navegador bloqueou uma das janelas das réplicas. Permita pop-ups para o EPIC Payments e tente novamente.",
      );
      return;
    }

    await Promise.all([
      handleGenerateBankPdf(
        f1State,
        f1Window,
      ),
      handleGenerateBankPdf(
        f2State,
        f2Window,
      ),
    ]);
  }


  async function handleRecoveryFilter() {
    if (
      !f1State?.data ||
      !f2State?.data
    ) {
      return;
    }

    try {
      const consolidation =
        await processRecoveryConsolidation(
          f1State.file.id,
          f2State.file.id,
        );

      const results =
        mapRecoveryConsolidationResults(
          consolidation,
        );

      setRecoveryResults(results);
      setPrintReady(false);
      setReportGeneratedAt(null);
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Não foi possível conciliar os ficheiros de recuperação.",
      );
    }
  }

  function getRecoveryReportBaseName() {
    const f1Name =
      f1State?.file.name || "Recuperacao";

    const cleanName =
      f1Name
        .replace(/\.xml\.pdf$/i, "")
        .replace(/\.pdf$/i, "")
        .replace(/\.xml$/i, "")
        .replace(/[^\p{L}\p{N}]+/gu, "_")
        .replace(/^_+|_+$/g, "");

    const year =
      String(
        selection?.date || "",
      ).slice(0, 4);

    const dateMatch =
      cleanName.match(/^(\d{2})(\d{2})/);

    let documentId = cleanName;

    if (
      dateMatch &&
      year.length === 4 &&
      !cleanName.startsWith(
        `${dateMatch[1]}${dateMatch[2]}${year}`,
      )
    ) {
      documentId =
        cleanName.replace(
          /^(\d{2})(\d{2})/,
          `${dateMatch[1]}${dateMatch[2]}${year}`,
        );
    }

    return (
      `Recuperacao_${documentId}_Resultado_Final`
    );
  }


  async function handlePreparePrint() {
    if (
      !f1State?.data ||
      !f2State?.data
    ) {
      return;
    }

    let results =
      recoveryResults;

    if (!results) {
      try {
        const consolidation =
          await processRecoveryConsolidation(
            f1State.file.id,
            f2State.file.id,
          );

        results =
          mapRecoveryConsolidationResults(
            consolidation,
          );

        setRecoveryResults(results);
      } catch (error) {
        window.alert(
          error instanceof Error
            ? error.message
            : "Não foi possível conciliar os ficheiros de recuperação.",
        );
        return;
      }
    }

    const generatedAt =
      new Date();

    setReportGeneratedAt(
      generatedAt,
    );
    setPrintReady(false);

    const recovered =
      results.filter(
        (movement) =>
          movement.recovery_status ===
          "RECUPERADA",
      );

    const unpaid =
      results.filter(
        (movement) =>
          movement.recovery_status ===
          "NAO_PAGA",
      );

    const printWindow =
      window.open(
        "",
        "_blank",
        "width=1050,height=780",
      );

    if (!printWindow) {
      window.alert(
        "O navegador bloqueou a janela do relatório. Permita pop-ups para o EPIC Payments e tente novamente.",
      );
      return;
    }

    const fileNames =
      selection!.files
        .map(
          (file) => file.name,
        )
        .join(" + ");

    const reportName =
      getRecoveryReportBaseName();

    const escape = (
      value:
        | string
        | number
        | null
        | undefined,
    ) =>
      String(value ?? "—")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");

    /*
     * Paginação por medidas reais do DOM, depois de carregar as fontes.
     * Recuperadas e não recuperadas nunca partilham a mesma página.
     * O limite de cada tabela fica acima do rodapé; não há estimativas
     * por número de caracteres nem limites fixos para as não recuperadas.
     */
    const renderHeader = (
      title: string,
      subtitle: string,
      compact = false,
    ) => `
      <header class="report-header ${
        compact
          ? "report-header-compact"
          : ""
      }">
        <div class="report-header-main">
          <img
            src="${window.location.origin}/branding/logo-epic-payments-all-white.png"
            alt="EPIC Payments"
          />

          <div class="report-header-copy">
            <h1>${escape(title)}</h1>
            <p>${escape(subtitle)}</p>
          </div>
        </div>

        <div class="report-generation">
          <div>
            <span>GERADO EM</span>
            <strong>${escape(
              formatDateTime(
                generatedAt,
              ),
            )}</strong>
          </div>

          <div>
            <span>COLABORADOR</span>
            <strong>${escape(
              generatedBy,
            )}</strong>
          </div>
        </div>
      </header>
    `;

    const renderMetadata = () => `
      <div class="metadata-grid">
        <div>
          <span>DATA DO PROCESSAMENTO</span>
          <strong>${escape(
            formatDate(
              selectedDate,
            ),
          )}</strong>
        </div>

        <div class="metadata-files">
          <span>FICHEIROS BANCÁRIOS</span>
          <strong>${escape(
            fileNames,
          )}</strong>
        </div>
      </div>
    `;

    const renderStats = () => `
      <div class="stats-grid">
        <div class="stat-card stat-processes">
          <span>PROCESSOS</span>
          <strong>${results.length}</strong>
        </div>

        <div class="stat-card stat-recovered">
          <span>RECUPERADAS</span>
          <strong>${recovered.length}</strong>
        </div>

        <div class="stat-card stat-unpaid">
          <span>NÃO RECUPERADAS</span>
          <strong>${unpaid.length}</strong>
        </div>
      </div>
    `;

    const renderRecoveredRows = (
      rows: RecoveryResult[],
    ) =>
      rows.map(
        (movement) => `
          <tr>
            <td>${escape(
              movement.bank_reference ||
              "—",
            )}</td>
            <td>${escape(
              movement.member_number ||
              "—",
            )}</td>
            <td>${escape(
              movement.name ||
              "—",
            )}</td>
            <td class="money">${escape(
              formatCurrency(
                movement.amount,
              ),
            )}</td>
            <td>${escape(
              movement.final_reason_code,
            )}</td>
            <td>RECUPERADA</td>
          </tr>
        `,
      ).join("");

    const renderUnpaidRows = (
      rows: RecoveryResult[],
    ) =>
      rows.map(
        (movement) => {
          const origin =
            getReturnOrigin(
              movement,
            );

          return `
            <tr>
              <td>${escape(
                movement.bank_reference ||
                "—",
              )}</td>
              <td>${escape(
                movement.member_number ||
                "—",
              )}</td>
              <td>${escape(
                movement.name ||
                "—",
              )}</td>
              <td class="money">${escape(
                formatCurrency(
                  movement.amount,
                ),
              )}</td>
              <td>
                <strong>${escape(
                  movement.final_reason_code,
                )}</strong>
                <span class="small-line">
                  ${escape(
                    movement.final_reason_description,
                  )}
                </span>
              </td>
              <td>
                ${escape(
                  origin.label,
                )}
                <span class="small-line">
                  ${escape(
                    origin.description,
                  )}
                </span>
              </td>
            </tr>
          `;
        },
      ).join("");

    const renderReportSection = (
      type: "recovered" | "unpaid",
      rows: RecoveryResult[],
      continuation: boolean,
    ) => {
      if (rows.length === 0) {
        return "";
      }

      const isRecovered = type === "recovered";
      const sectionTitle = isRecovered
        ? "Cobranças recuperadas"
        : "Cobranças não recuperadas";
      const sectionCount = isRecovered
        ? recovered.length
        : unpaid.length;

      const tableHead = isRecovered
        ? `
          <tr>
            <th>Ref.</th>
            <th>Nº Sócio</th>
            <th>Nome</th>
            <th>Valor</th>
            <th>Código</th>
            <th>Resultado</th>
          </tr>
        `
        : `
          <tr>
            <th>Ref.</th>
            <th>Nº Sócio</th>
            <th>Nome</th>
            <th>Valor</th>
            <th>Código / Motivo</th>
            <th>Origem</th>
          </tr>
        `;

      const tableBody = isRecovered
        ? renderRecoveredRows(rows)
        : renderUnpaidRows(rows);

      return `
        <div class="report-section ${
          isRecovered
            ? "report-section-recovered"
            : "report-section-unpaid"
        }">
          <div class="section-heading">
            <div>
              <strong>${escape(sectionTitle)}</strong>
              <span>
                ${sectionCount}
                cobrança${sectionCount === 1 ? "" : "s"}
              </span>
            </div>

            ${
              !continuation
                ? `
                    <small>
                      ${
                        isRecovered
                          ? "Referências com código 0000 no F1 que não surgiram devolvidas no F2."
                          : "Inclui rejeições do F1 e referências inicialmente aceites no F1 que surgiram devolvidas no F2."
                      }
                    </small>
                  `
                : ""
            }
          </div>

          <table class="${
            isRecovered
              ? "recovery-print-table recovery-print-table-recovered"
              : "recovery-print-table recovery-print-table-unpaid"
          }">
            <thead>${tableHead}</thead>
            <tbody>${tableBody}</tbody>
          </table>
        </div>
      `;
    };

    const sectionsHtml = [
      renderReportSection("recovered", recovered, false),
      renderReportSection("unpaid", unpaid, false),
    ].join("");

    const html = `
      <!doctype html>
      <html lang="pt">
        <head>
          <meta charset="utf-8" />
          <title>${escape(
            reportName,
          )}</title>

          <style>
            * {
              box-sizing: border-box;
            }

            @page {
              size: A4 portrait;
              margin: 0;
            }

            html,
            body {
              margin: 0;
              padding: 0;
              background: #dddddd;
              font-family:
                Arial,
                Helvetica,
                sans-serif;
              color: #111111;
              -webkit-print-color-adjust:
                exact;
              print-color-adjust:
                exact;
            }

            .toolbar {
              position: sticky;
              top: 0;
              z-index: 20;
              display: flex;
              justify-content: center;
              padding: 12px;
              background: #f4f4f4;
              border-bottom:
                1px solid #cccccc;
            }

            .toolbar button {
              height: 40px;
              padding: 0 18px;
              border: 0;
              border-radius: 8px;
              background: #111111;
              color: #ffffff;
              font-weight: 800;
              cursor: pointer;
            }

            .document {
              padding:
                16px 0
                26px;
            }

            .report-page {
              position: relative;
              width: 210mm;
              height: 297mm;
              min-height: 297mm;
              margin: 0 auto 14px;
              overflow: visible;
              background: #ffffff;
              padding: 0;
              page-break-inside: avoid;
              break-inside: avoid-page;
              page-break-after: always;
              break-after: page;
              box-shadow:
                0 5px 22px
                rgba(0,0,0,.14);
            }

            .report-content {
              position: absolute;
              top: 6mm;
              right: 10mm;
              bottom: 17mm;
              left: 10mm;
              display: flow-root;
              overflow: visible;
            }

            .report-page-first .report-content {
              top: 64mm;
            }

            #recovery-report-source {
              display: none !important;
            }

            .report-notice {
              width: min(94vw, 210mm);
              margin: 14px auto;
              padding: 14px 18px;
              border: 1px solid #c9deec;
              border-radius: 8px;
              background: #ffffff;
              color: #152536;
              font-size: 13px;
              line-height: 1.5;
            }

            body[data-pagination-state="ready"] .report-notice {
              display: none;
            }

            body[data-pagination-state="error"] .report-notice {
              border-color: #d59c9c;
              color: #a51d24;
            }

            body:not([data-pagination-state="ready"]) #recovery-print-pages {
              visibility: hidden;
            }

            .toolbar button:disabled {
              cursor: wait;
              opacity: .6;
            }

            .report-page:last-child {
              page-break-after: auto;
              break-after: auto;
            }

            .report-header {
              position: absolute;
              top: 0;
              left: 0;
              right: 0;
              height: 58mm;
              display: flex;
              align-items: center;
              justify-content: space-between;
              gap: 10mm;
              padding: 10mm 12mm 8mm;
              background: #092D4A;
              border-bottom: .8mm solid #0E5A8A;
              color: #ffffff;
            }

            .report-header-main {
              display: flex;
              flex-direction: column;
              justify-content: space-between;
              align-items: flex-start;
              min-width: 0;
              height: 100%;
              flex: 1;
            }

            .report-header img {
              width: 48mm;
              max-height: 15mm;
              object-fit: contain;
              object-position: left center;
            }

            .report-header-copy {
              min-width: 0;
            }

            .report-header h1 {
              margin: 0;
              color: #ffffff;
              font-size: 21pt;
              line-height: 1.05;
              font-weight: 800;
            }

            .report-header p {
              margin: 2.2mm 0 0;
              color: #D8E8F3;
              font-size: 8.5pt;
              line-height: 1.25;
              font-weight: 400;
            }

            .report-generation {
              width: 50mm;
              min-width: 50mm;
              padding-left: 7mm;
              border-left: .3mm solid #6E94AE;
              display: grid;
              gap: 4mm;
            }

            .report-generation div {
              display: grid;
              gap: 1.1mm;
            }

            .report-generation span {
              color: #BFD6E5;
              font-size: 6.8pt;
              line-height: 1;
              font-weight: 700;
            }

            .report-generation strong {
              color: #ffffff;
              font-size: 8pt;
              line-height: 1.2;
              font-weight: 800;
              overflow-wrap: anywhere;
            }

            .report-header-compact {
              height: 58mm;
            }

            .metadata-grid {
              display: grid;
              grid-template-columns:
                63mm
                1fr;
              margin-top: 0;
              border: .25mm solid #C9DEEC;
              background: #ffffff;
            }

            .metadata-grid > div {
              min-height: 18mm;
              padding: 3.4mm 3.6mm;
              border-right: .18mm solid #DCE6ED;
            }

            .metadata-grid > div:last-child {
              border-right: 0;
            }

            .metadata-grid span,
            .stats-grid span {
              display: block;
              margin-bottom: 1.6mm;
              color: #66788A;
              font-size: 6.8pt;
              line-height: 1;
              font-weight: 800;
            }

            .metadata-grid strong {
              display: block;
              color: #152536;
              font-size: 10pt;
              line-height: 1.22;
              font-weight: 800;
              overflow-wrap: anywhere;
            }

            .stats-grid {
              display: grid;
              grid-template-columns:
                1fr
                1fr
                1fr;
              margin-top: 4.5mm;
              border: .25mm solid #DCE6ED;
            }

            .stat-card {
              min-height: 17mm;
              padding: 3.2mm 3.6mm;
              border-right: .18mm solid #DCE6ED;
            }

            .stat-card:last-child {
              border-right: 0;
            }

            .stat-card strong {
              display: block;
              color: #152536;
              font-size: 19pt;
              line-height: 1;
              font-weight: 800;
            }

            .stat-processes {
              background: #EAF4FB;
            }

            .stat-recovered {
              background: #E7F7EF;
            }

            .stat-recovered strong {
              color: #16734A;
            }

            .stat-unpaid {
              background: #FCECEC;
            }

            .stat-unpaid strong {
              color: #C84242;
            }

            .section-heading {
              display: flex;
              align-items: flex-end;
              justify-content: space-between;
              gap: 6mm;
              margin: 4mm 0 1.8mm;
            }

            .section-heading div {
              display: flex;
              align-items: baseline;
              gap: 3mm;
            }

            .section-heading strong {
              color: #152536;
              font-size: 11.5pt;
              line-height: 1;
              font-weight: 800;
              text-transform: uppercase;
            }

            .section-heading span,
            .section-heading small {
              color: #66788A;
              font-size: 7pt;
              line-height: 1.25;
            }

            .section-heading small {
              max-width: 82mm;
              text-align: right;
            }

            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              font-size: 6.4pt;
              color: #152536;
            }

            th,
            td {
              border: .18mm solid #DCE6ED;
              padding: 1.35mm 1.7mm;
              vertical-align: top;
            }

            thead {
              display: table-header-group;
            }

            tr {
              page-break-inside: avoid;
              break-inside: avoid;
            }

            th {
              background: #092D4A;
              color: #ffffff;
              text-align: center;
              font-size: 6.1pt;
              line-height: 1.1;
              font-weight: 800;
              text-transform: uppercase;
            }

            tbody tr:nth-child(even) td {
              background: #F7FAFC;
            }

            th:nth-child(1),
            td:nth-child(1) {
              width: 8%;
            }

            th:nth-child(2),
            td:nth-child(2) {
              width: 13%;
            }

            th:nth-child(3),
            td:nth-child(3) {
              width: 27%;
            }

            th:nth-child(4),
            td:nth-child(4) {
              width: 12%;
            }

            th:nth-child(5),
            td:nth-child(5) {
              width: 17%;
            }

            th:nth-child(6),
            td:nth-child(6) {
              width: 23%;
            }

            td.money {
              font-weight: 800;
              white-space: nowrap;
            }

            .small-line {
              display: block;
              margin-top: .8mm;
              color: #66788A;
              font-size: 5.9pt;
              line-height: 1.16;
            }

            .report-section + .report-section {
              margin-top: 4.5mm;
              padding-top: 1mm;
              border-top: .18mm solid #DCE6ED;
            }

            .recovery-print-table-recovered td {
              padding-top: 1.05mm;
              padding-bottom: 1.05mm;
              line-height: 1.08;
            }

            .recovery-print-table-unpaid td {
              padding-top: 1mm;
              padding-bottom: 1mm;
              line-height: 1.10;
              overflow-wrap: anywhere;
            }

            .report-page-continuation
            .report-content > .report-section:first-child
            .section-heading {
              margin-top: 0;
            }

            footer {
              position: absolute;
              left: 12mm;
              right: 12mm;
              bottom: 6.5mm;
              display: flex;
              justify-content: space-between;
              padding-top: 2mm;
              border-top: .18mm solid #DCE6ED;
              color: #7C8B99;
              font-size: 6.5pt;
            }

            @media print {
              html,
              body {
                background: #ffffff;
              }

              .toolbar {
                display: none;
              }

              .document {
                padding: 0;
              }

              .report-page {
                width: 210mm;
                height: 297mm;
                min-height: 297mm;
                  margin: 0;
                box-shadow: none;
                page-break-inside: avoid;
                break-inside: avoid-page;
                page-break-after: always;
                break-after: page;
              }

              .report-page:last-child {
                page-break-after: auto;
                break-after: auto;
              }

              body[data-pagination-state="preparing"] #recovery-print-pages,
              body[data-pagination-state="error"] #recovery-print-pages {
                display: none !important;
              }
            }
          </style>
        </head>

        <body data-pagination-state="preparing">
          <div class="toolbar">
            <button id="recovery-print-button" type="button" disabled>
              A preparar páginas...
            </button>
          </div>

          <div id="recovery-print-status" class="report-notice" role="status">
            A calcular o espaço disponível e a verificar todas as cobranças...
          </div>

          <template id="recovery-report-header">
            ${renderHeader(
              "Relatório de Recuperação",
              "Resultado final da conciliação F1 + F2",
              false,
            )}
          </template>
          <template id="recovery-report-summary">
            ${renderMetadata()}
            ${renderStats()}
          </template>

          <div id="recovery-report-source" hidden>
            ${sectionsHtml}
          </div>
          <main id="recovery-print-pages" class="document"></main>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(
      html,
    );
    printWindow.document.close();
    const reportDocument = printWindow.document;
    const reportView = printWindow;
    const pagesRoot = reportDocument.querySelector<HTMLElement>(
      "#recovery-print-pages",
    );
    const printButton = reportDocument.querySelector<HTMLButtonElement>(
      "#recovery-print-button",
    );
    const statusMessage = reportDocument.querySelector<HTMLElement>(
      "#recovery-print-status",
    );
    const headerTemplate = reportDocument.querySelector<HTMLTemplateElement>(
      "#recovery-report-header",
    );
    const summaryTemplate = reportDocument.querySelector<HTMLTemplateElement>(
      "#recovery-report-summary",
    );

    const showPaginationError = (error: unknown) => {
      if (reportView.closed) return;
      reportDocument.body.dataset.paginationState = "error";
      if (statusMessage) {
        statusMessage.textContent =
          "Não foi possível preparar um relatório completo para impressão. " +
          (error instanceof Error ? error.message : "Volte a gerar o relatório.");
      }
      if (printButton) {
        printButton.disabled = true;
        printButton.textContent = "Relatório não pronto para impressão";
      }
      setPrintReady(false);
    };

    if (
      !pagesRoot || !printButton || !statusMessage ||
      !headerTemplate || !summaryTemplate
    ) {
      showPaginationError(new Error("A janela do relatório não ficou disponível."));
      return;
    }

    // Keep immutable source rows: beforeprint can safely repaginate the report.
    const sources = Array.from(
      reportDocument.querySelectorAll<HTMLElement>(
        "#recovery-report-source .report-section",
      ),
    ).map((section) => {
      const kind = section.classList.contains("report-section-recovered")
        ? "recovered"
        : "unpaid";
      const rows = Array.from(
        section.querySelectorAll<HTMLTableRowElement>("tbody > tr"),
      );
      rows.forEach((row, index) => {
        row.dataset.recoveryRow = `${kind}:${index}`;
      });
      return { kind, section, rows };
    });

    type PrintSource = (typeof sources)[number];
    type PrintPage = {
      page: HTMLElement;
      content: HTMLElement;
      footer: HTMLElement;
      pageNumber: HTMLElement;
    };

    const expectedRowKeys = sources.flatMap((source) =>
      source.rows.map((row) => row.dataset.recoveryRow || ""),
    );
    let paginating = false;

    const paginateReport = () => {
      if (paginating || reportView.closed) return;
      paginating = true;
      reportDocument.body.dataset.paginationState = "paginating";
      try {
        pagesRoot.replaceChildren();
        const pages: PrintPage[] = [];

        const createPage = (): PrintPage => {
          const firstPage = pages.length === 0;
          const page = reportDocument.createElement("section");

          page.className = firstPage
            ? "report-page report-page-first"
            : "report-page report-page-continuation";

          const content = reportDocument.createElement("div");
          content.className = "report-content";

          if (firstPage) {
            page.appendChild(headerTemplate.content.cloneNode(true));
            content.appendChild(summaryTemplate.content.cloneNode(true));
          }

          page.appendChild(content);

          const footer = reportDocument.createElement("footer");
          const brand = reportDocument.createElement("span");
          brand.textContent = "EPIC PAYMENTS \u00b7 RELAT\u00d3RIO DE RECUPERA\u00c7\u00c3O";

          const pageNumber = reportDocument.createElement("span");
          pageNumber.textContent = `P\u00e1gina ${pages.length + 1}`;

          footer.append(brand, pageNumber);
          page.appendChild(footer);
          pagesRoot.appendChild(page);

          const context = {
            page,
            content,
            footer,
            pageNumber,
          };

          pages.push(context);
          return context;
        };

        const appendSection = (
          context: PrintPage,
          source: PrintSource,
          continuation: boolean,
        ) => {
          const section = source.section.cloneNode(true) as HTMLElement;

          const table = section.querySelector<HTMLTableElement>("table");
          const body = section.querySelector<HTMLTableSectionElement>("tbody");

          if (!table || !body) {
            throw new Error(
              "N\u00e3o foi poss\u00edvel preparar a tabela de cobran\u00e7as.",
            );
          }

          body.replaceChildren();

          if (continuation) {
            section.querySelector(".section-heading small")?.remove();
          }

          context.content.appendChild(section);

          return { section, table, body };
        };

        // CSS uses millimetres. Measure that scale in the actual report window,
        // so browser zoom / pixel density never becomes a guessed row height.
        const pixelsPerMm = () => {
          const width = pages[0]?.page.getBoundingClientRect().width || 0;
          if (width <= 0) throw new Error("Não foi possível medir a página A4.");
          return width / 210;
        };
        const limitFor = (context: PrintPage) => Math.min(
          context.content.getBoundingClientRect().bottom,
          context.footer.getBoundingClientRect().top - 3 * pixelsPerMm(),
        ) - 1; // One extra CSS pixel covers fractional border rounding.

        const fits = (context: PrintPage): boolean => {
          const limit = limitFor(context);

          return (
            Array.from(context.content.children).every(
              (element) =>
                element.getBoundingClientRect().bottom <= limit,
            ) &&
            Array.from(
              context.content.querySelectorAll("table"),
            ).every(
              (table) =>
                table.getBoundingClientRect().bottom <= limit,
            )
          );
        };

        for (const source of sources) {
          if (source.rows.length === 0) continue;

          // Reuse the previous page when there is available space.
          let current = pages[pages.length - 1] || createPage();

          let active = appendSection(current, source, false);

          for (const [index, sourceRow] of source.rows.entries()) {
            const row = sourceRow.cloneNode(true) as HTMLTableRowElement;

            active.body.appendChild(row);

            if (fits(current)) continue;

            row.remove();

            // Never leave an empty table or orphan section heading.
            if (active.body.rows.length === 0) {
              active.section.remove();

              const hasPreviousSection = Boolean(
                current.content.querySelector(".report-section"),
              );

              if (
                !current.page.classList.contains("report-page-first") &&
                !hasPreviousSection
              ) {
                throw new Error(
                  "Uma cobran\u00e7a n\u00e3o cabe inteira numa folha A4.",
                );
              }
            }

            // Only create a new page when the next complete row cannot fit.
            current = createPage();

            active = appendSection(
              current,
              source,
              index > 0,
            );

            active.body.appendChild(row);

            if (!fits(current)) {
              throw new Error(
                "Uma cobran\u00e7a n\u00e3o cabe inteira numa folha A4. " +
                "O relat\u00f3rio foi bloqueado para preservar a informa\u00e7\u00e3o.",
              );
            }
          }
        }

        if (pages.length === 0) {
          const emptyPage = createPage();
          const empty = reportDocument.createElement("p");

          empty.textContent = "N\u00e3o existem cobran\u00e7as para apresentar.";

          emptyPage.content.appendChild(empty);
        }

        pages.forEach((context, index) => {
          context.pageNumber.textContent = `Página ${index + 1} de ${pages.length}`;
        });

        // Printing is enabled only when every source row appears exactly once,
        // in its original order, and entirely above the reserved footer space.
        const printedRows = Array.from(
          pagesRoot.querySelectorAll<HTMLTableRowElement>("tbody > tr"),
        );
        if (
          printedRows.length !== expectedRowKeys.length ||
          printedRows.some((row, index) =>
            row.dataset.recoveryRow !== expectedRowKeys[index],
          )
        ) {
          throw new Error("A contagem ou a ordem das cobranças não corresponde aos dados originais.");
        }
        if (
          sources.filter((source) => source.kind === "recovered")
            .reduce((total, source) => total + source.rows.length, 0) !== recovered.length ||
          sources.filter((source) => source.kind === "unpaid")
            .reduce((total, source) => total + source.rows.length, 0) !== unpaid.length
        ) {
          throw new Error("Faltam cobranças na preparação do relatório.");
        }
        for (const context of pages) {
          if (!fits(context)) {
            throw new Error(
              "Foi detetada sobreposi\u00e7\u00e3o com o rodap\u00e9.",
            );
          }

          const bodies = Array.from(
            context.content.querySelectorAll<HTMLTableSectionElement>(
              ".report-section tbody",
            ),
          );

          if (bodies.some((body) => body.rows.length === 0)) {
            throw new Error("Foi detetada uma tabela vazia.");
          }

          if (
            !context.page.classList.contains("report-page-first") &&
            bodies.length === 0
          ) {
            throw new Error("Foi detetada uma p\u00e1gina vazia.");
          }

          const rows = Array.from(
            context.content.querySelectorAll<HTMLTableRowElement>(
              "tbody > tr",
            ),
          );

          for (const row of rows) {
            if (row.getBoundingClientRect().bottom > limitFor(context)) {
              throw new Error(
                "Uma linha ultrapassa a \u00e1rea de impress\u00e3o segura.",
              );
            }
          }
        }

        reportDocument.body.dataset.paginationState = "ready";
        reportDocument.body.dataset.expectedRows = String(expectedRowKeys.length);
        reportDocument.body.dataset.renderedRows = String(printedRows.length);
        printButton.disabled = false;
        printButton.textContent = "Guardar / Imprimir PDF";
        statusMessage.textContent =
          `${printedRows.length} cobranças verificadas em ${pages.length} página${pages.length === 1 ? "" : "s"}.`;
      } finally {
        paginating = false;
      }
    };

    // Recheck with print media active (also covers Ctrl+P). A failure shows an
    // explicit notice instead of silently printing incomplete financial data.
    reportView.addEventListener("beforeprint", () => {
      try {
        if (reportDocument.fonts.status !== "loaded") {
          throw new Error("Aguarde que as fontes terminem de carregar e tente novamente.");
        }
        paginateReport();
      } catch (error) {
        showPaginationError(error);
      }
    });

    printButton.addEventListener("click", () => {
      try {
        paginateReport();
        reportView.focus();
        reportView.print();
      } catch (error) {
        showPaginationError(error);
      }
    });

    try {
      // The same fonts, column widths and row styles are used on screen/print.
      await reportDocument.fonts.ready;
      if (reportView.closed) return;
      paginateReport();
      setPrintReady(true);
      reportView.focus();
    } catch (error) {
      showPaginationError(error);
    }

  }


  return (
    <div className="processing-workspace">
      <header className="processing-workspace-topbar">
        <div className="processing-workspace-title">
          <button
            type="button"
            className="processing-back-button"
            onClick={onClose}
          >
            <ArrowLeft size={18} />
            Voltar ao calendário
          </button>

          <div>
            <span className="section-label">
              EPIC Payments
            </span>

            <h1>
              {isRecoverySelection
                ? "Processamento de recuperação"
                : "Processamento bancário"}
            </h1>

            <p>
              {formatDate(selection.date)}
            </p>
          </div>
        </div>

        <div className="processing-workspace-status">
          <span>
            <Layers3 size={16} />
            {selection.files.length} ficheiro
            {selection.files.length === 1
              ? ""
              : "s"}
          </span>
        </div>
      </header>


      <main className="processing-workspace-content">
        {isRecoverySelection ? (
          <section className="recovery-top-actions">
            <div className="recovery-top-actions-copy">
              <span className="section-label">
                Recuperação
              </span>

              <h2>
                Conciliação F1 + F2
              </h2>

              <p>
                Pode consultar a conciliação no ecrã ou gerar diretamente o relatório final.
              </p>
            </div>

            <div
              className="recovery-top-actions-grid"
              style={
                isRecoveryXmlPair
                  ? {
                      gridTemplateColumns:
                        "repeat(3, minmax(0, 1fr))",
                    }
                  : undefined
              }
            >
              <button
                type="button"
                className={[
                  "recovery-top-action-card",
                  recoveryResults
                    ? "recovery-top-action-card-complete"
                    : "",
                ].join(" ")}
                disabled={
                  !recoveryPairReady
                }
                onClick={
                  handleRecoveryFilter
                }
              >
                <span className="recovery-top-action-icon">
                  <SearchCheck
                    size={23}
                  />
                </span>

                <span className="recovery-top-action-text">
                  <strong>
                    Conciliar F1 + F2
                  </strong>

                  <small>
                    Ler os dois ficheiros e apresentar o resultado final da conciliação.
                  </small>
                </span>

                {recoveryResults ? (
                  <CheckCircle2
                    className="recovery-top-action-check"
                    size={18}
                  />
                ) : null}
              </button>

              {isRecoveryXmlPair ? (
                <button
                  type="button"
                  className={[
                    "recovery-top-action-card",
                    "recovery-top-action-card-pdf",
                  ].join(" ")}
                  disabled={
                    !recoveryPairReady
                  }
                  onClick={
                    handleGenerateRecoveryReplicas
                  }
                >
                  <span className="recovery-top-action-icon">
                    <FileDown
                      size={23}
                    />
                  </span>

                  <span className="recovery-top-action-text">
                    <strong>
                      Gerar réplica
                    </strong>

                    <small>
                      Gerar em simultâneo as réplicas bancárias originais do F1 e do F2, sem conciliação.
                    </small>
                  </span>
                </button>
              ) : null}

              <button
                type="button"
                className={[
                  "recovery-top-action-card",
                  "recovery-top-action-card-pdf",
                  printReady
                    ? "recovery-top-action-card-complete"
                    : "",
                ].join(" ")}
                disabled={
                  !recoveryPairReady
                }
                onClick={
                  handlePreparePrint
                }
              >
                <span className="recovery-top-action-icon">
                  <Printer
                    size={23}
                  />
                </span>

                <span className="recovery-top-action-text">
                  <strong>
                    Gerar PDF
                  </strong>

                  <small>
                    Conciliar automaticamente F1 + F2 e preparar o relatório final para guardar ou imprimir.
                  </small>
                </span>
              </button>
            </div>
          </section>
        ) : null}
        <section className="processing-summary-grid">
          <article className="processing-summary-card processing-summary-card-files">
            <span>
              Ficheiros selecionados
            </span>

            <strong>
              {selection.files.length}
            </strong>

            <div className="processing-selected-file-types">
              {pdfCount > 0 ? (
                <span className="processing-file-count-badge processing-file-count-pdf">
                  PDF {pdfCount}
                </span>
              ) : null}

              {xmlCount > 0 ? (
                <span className="processing-file-count-badge processing-file-count-xml">
                  XML {xmlCount}
                </span>
              ) : null}

              {recoveryFiles.length > 0 ? (
                <span className="processing-file-count-badge processing-file-count-recovery">
                  REC {recoveryFiles.length}
                </span>
              ) : null}
            </div>
          </article>

          <article className="processing-summary-card processing-summary-card-accepted">
            <span>
              Total de aceites
            </span>

            <strong>
              {displayTotals.accepted}
            </strong>

            <small>
              {hasLoadedDisplayMovements
                ? formatCurrency(
                    displayTotals.acceptedAmount,
                  )
                : "A aguardar leitura"}
            </small>
          </article>

          <article className="processing-summary-card processing-summary-card-rejected">
            <span>
              Total de rejeitados
            </span>

            <strong>
              {displayTotals.rejected}
            </strong>

            <small>
              {hasLoadedDisplayMovements
                ? formatCurrency(
                    displayTotals.rejectedAmount,
                  )
                : "A aguardar leitura"}
            </small>
          </article>

          <article className="processing-summary-card processing-summary-card-movements">
            <span>
              Movimentos lidos
            </span>

            <strong>
              {displayTotals.movements}
            </strong>

            <small>
              {displayTotals.movements > 0
                ? formatCurrency(
                    displayTotals.amount,
                  )
                : "A aguardar leitura"}
            </small>
          </article>
        </section>


        <section className="processing-toolbar">
          <div>
            <span className="section-label">
              Ficheiros em processamento
            </span>

            <h2>
              {isRecoverySelection
                ? "Conteúdo original de cada ficheiro"
                : "Todos os movimentos apresentados por ficheiro"}
            </h2>

            <p>
              {isRecoverySelection
                ? "F1 e F2 são apresentados separadamente. Nesta fase ainda não é feita qualquer conciliação entre os dois ficheiros."
                : showOnlyUnpaid
                  ? "A mostrar apenas os sócios com cobrança não paga."
                  : "São apresentados todos os movimentos bancários, incluindo pagamentos aceites e rejeitados."}
            </p>
          </div>

          {!isRecoverySelection ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="processing-filter-button"
                disabled={!hasLoadedMovements}
                aria-pressed={
                  showOnlyUnpaid
                }
                onClick={() =>
                  setShowOnlyUnpaid(
                    (current) =>
                      !current,
                  )
                }
              >
                <Filter size={17} />
                {showOnlyUnpaid
                  ? "Mostrar todos"
                  : "Filtrar sócios"}
              </button>

              {communicationSourceState ? (
  <button
    type="button"
    className="processing-pdf-button"
    disabled={
      communicationSourceState.loading ||
      Boolean(communicationSourceState.error) ||
      !communicationSourceState.data
    }
    onClick={() =>
      handleGenerateBankPdf(
        communicationSourceState,
      )
    }
    title="Gerar PDF bancário"
  >
    <FileDown size={18} />

    <span>Gerar PDF</span>
  </button>
) : null}

              <button
                type="button"
                className="processing-filter-button"
                disabled={
                  !communicationSourceState ||
                  communicationUnpaidCount === 0
                }
                onClick={
                  handleOpenCommunication
                }
                title={
                  communicationUnpaidCount > 0
                    ? `Abrir Comunicação com ${communicationUnpaidCount} processo(s) não cobrado(s)`
                    : "Não existem mensalidades não cobradas para comunicar."
                }
                style={{
                  borderColor: "#8f0008",
                  background:
                    "linear-gradient(110deg, #720007 0%, #a6000b 55%, #c80c16 100%)",
                  color: "#ffffff",
                  boxShadow:
                    "0 5px 14px rgba(135, 0, 8, .16)",
                }}
              >
                <MessageSquareText
                  size={17}
                />
                Comunicação

                {communicationUnpaidCount > 0 ? (
                  <span
                    style={{
                      minWidth: "20px",
                      height: "20px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: "999px",
                      padding: "0 6px",
                      background:
                        "rgba(255,255,255,.18)",
                      fontSize: "10px",
                      fontWeight: 900,
                    }}
                  >
                    {
                      communicationUnpaidCount
                    }
                  </span>
                ) : null}
              </button>
            </div>
          ) : null}
        </section>


        <div className="processing-file-groups">
          {fileStates.map(
            (state, index) => {
              const Icon =
                getFileIcon(
                  state.file,
                );

              const recovery =
                isRecoveryFile(
                  state.file,
                );

              const recoveryPart =
                getRecoveryPart(
                  state.file,
                );

              return (
                <section
                  key={state.file.id}
                  className="processing-file-group"
                >
                  <header className="processing-file-group-header">
                    <div className="processing-file-heading">
                      <span className="processing-file-index">
                        {String(
                          index + 1,
                        ).padStart(
                          2,
                          "0",
                        )}
                      </span>

                      <span className="processing-file-type-icon">
                        <Icon size={20} />
                      </span>

                      <div>
                        <h3>
                          {state.file.name}
                        </h3>

                        <p>
                          {recovery
                            ? `RECUPERAÇÃO · FICHEIRO ${recoveryPart ?? "—"}`
                            : state.file.type.toUpperCase()}

                          {state.file.size
                            ? ` · ${state.file.size}`
                            : ""}

                          {state.data
                            ? ` · ${state.data.parsed_transactions} movimentos · ${formatCurrency(
                                state.data.parsed_total_amount,
                              )}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    {state.loading ? (
                      <span className="processing-file-state processing-file-state-loading">
                        <Loader2
                          size={13}
                          className="processing-spinner"
                        />
                        A ler ficheiro
                      </span>
                    ) : null}

                    {!state.loading &&
                    state.data ? (
                      <span className="processing-file-state processing-file-state-success">
                        <CheckCircle2
                          size={13}
                        />
                        Leitura concluída
                      </span>
                    ) : null}

                    {!state.loading &&
                    state.error ? (
                      <span className="processing-file-state processing-file-state-warning">
                        <AlertTriangle
                          size={13}
                        />
                        Leitura indisponível
                      </span>
                    ) : null}
                  </header>


                  <div className="processing-table-shell">
                    {recovery ? (
                      <div className="processing-table-head processing-recovery-source-grid">
                        <span>
                          Ref. Cobrança
                        </span>
                        <span>Nº Sócio</span>
                        <span>Nome</span>
                        <span>Valor</span>
                        <span>Código</span>
                      </div>
                    ) : (
                      <div className="processing-table-head">
                        <span>Nº Sócio</span>
                        <span>Nome</span>
                        <span>Valor</span>
                        <span>Motivo</span>
                      </div>
                    )}


                    {state.loading ? (
                      <div className="processing-empty-table">
                        <Loader2
                          size={26}
                          className="processing-spinner"
                        />

                        <strong>
                          A ler movimentos bancários...
                        </strong>

                        <span>
                          O EPIC Payments está a analisar o ficheiro.
                        </span>
                      </div>
                    ) : null}


                    {!state.loading &&
                    state.error ? (
                      <div className="processing-empty-table">
                        <AlertTriangle
                          size={23}
                        />

                        <strong>
                          Não foi possível ler o ficheiro
                        </strong>

                        <span>
                          {state.error}
                        </span>
                      </div>
                    ) : null}


                    {!state.loading &&
                    state.data ? (
                      <div className="processing-table-body">
                        {state.data.movements
                          .filter(
                            (movement) =>
                              !recovery &&
                              showOnlyUnpaid
                                ? movement.reason_code !==
                                  "0000"
                                : true,
                          )
                          .map(
                            (movement) => {
                              const accepted =
                                movement.reason_code ===
                                "0000";

                              const normalized =
                                movement.original_member_reference !==
                                movement.member_number;

                              if (recovery) {
                                return (
                                  <div
                                    key={`${state.file.id}-${movement.sequence}`}
                                    className={[
                                      "processing-table-row",
                                      "processing-recovery-source-grid",
                                      accepted
                                        ? "processing-table-row-accepted"
                                        : "processing-table-row-rejected",
                                    ].join(
                                      " ",
                                    )}
                                  >
                                    <div>
                                      <strong>
                                        {movement.bank_reference ||
                                          "—"}
                                      </strong>
                                    </div>

                                    <div className="processing-member-cell">
                                      <strong>
                                        {movement.member_number ||
                                          "—"}
                                      </strong>

                                      {normalized ? (
                                        <small>
                                          Banco:{" "}
                                          {
                                            movement.original_member_reference
                                          }
                                        </small>
                                      ) : null}
                                    </div>

                                    <div>
                                      {movement.name ||
                                        "—"}
                                    </div>

                                    <div className="processing-amount-cell">
                                      {formatCurrency(
                                        movement.amount,
                                      )}
                                    </div>

                                    <div className="processing-reason-cell">
                                      <ReasonCodeTooltip
                                        code={
                                          movement.reason_code ||
                                          "—"
                                        }
                                        description={
                                          movement.reason_description ||
                                          ""
                                        }
                                        accepted={
                                          accepted
                                        }
                                      />

                                      {isImportantRejectedCode(
                                        movement,
                                      ) ? (
                                        <span
                                          className="processing-important-code-alert"
                                          title={`Código ${movement.reason_code}: ${movement.reason_description || "rejeição que requer verificação"}`}
                                          aria-label={`Alerta para código ${movement.reason_code}`}
                                        >
                                          <AlertTriangle
                                            size={17}
                                            strokeWidth={2.5}
                                          />
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={`${state.file.id}-${movement.sequence}`}
                                  className={[
                                    "processing-table-row",
                                    accepted
                                      ? "processing-table-row-accepted"
                                      : "processing-table-row-rejected",
                                  ].join(
                                    " ",
                                  )}
                                >
                                  <div className="processing-member-cell">
                                    <strong>
                                      {movement.member_number ||
                                        "—"}
                                    </strong>

                                    {normalized ? (
                                      <small>
                                        Banco:{" "}
                                        {
                                          movement.original_member_reference
                                        }
                                      </small>
                                    ) : null}
                                  </div>

                                  <div>
                                    {movement.name ||
                                      "—"}
                                  </div>

                                  <div className="processing-amount-cell">
                                    {formatCurrency(
                                      movement.amount,
                                    )}
                                  </div>

                                  <div className="processing-reason-cell">
                                    <ReasonCodeTooltip
                                      code={
                                        movement.reason_code ||
                                        "—"
                                      }
                                      description={
                                        movement.reason_description ||
                                        ""
                                      }
                                      accepted={
                                        accepted
                                      }
                                    />

                                      {isImportantRejectedCode(
                                        movement,
                                      ) ? (
                                        <span
                                          className="processing-important-code-alert"
                                          title={`Código ${movement.reason_code}: ${movement.reason_description || "rejeição que requer verificação"}`}
                                          aria-label={`Alerta para código ${movement.reason_code}`}
                                        >
                                          <AlertTriangle
                                            size={17}
                                            strokeWidth={2.5}
                                          />
                                        </span>
                                      ) : null}
                                  </div>
                                </div>
                              );
                            },
                          )}
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            },
          )}
        </div>

        {isRecoverySelection ? (
          <>
            {recoveryResults ? (
              <section
                id="recovery-filter-result"
                className="recovery-result-card"
              >
                <header className="recovery-result-header">
                  <div>
                    <span className="section-label">
                      Resultado da conciliação
                    </span>

                    <h2>
                      Conciliação F1 + F2
                    </h2>

                    <p>
                      Resultado calculado exclusivamente pela Referência da Cobrança.
                    </p>
                  </div>

                  <div className="recovery-result-stats">
                    <span className="recovery-stat recovery-stat-success">
                      <strong>
                        {recoveredCount}
                      </strong>
                      recuperados
                    </span>

                    <span className="recovery-stat recovery-stat-danger">
                      <strong>
                        {unpaidCount}
                      </strong>
                      não pagos
                    </span>
                  </div>
                </header>

                <div className="recovery-result-table">
                  <div className="recovery-result-table-head recovery-filter-grid">
                    <span>
                      Ref. Cobrança
                    </span>
                    <span>Nº Sócio</span>
                    <span>Nome</span>
                    <span>Valor</span>
                    <span>Estado</span>
                    <span>Código</span>
                    <span>Conclusão</span>
                  </div>

                  {recoveryResults.map(
                    (movement) => (
                      <div
                        key={`filtered-${movement.sequence}-${movement.bank_reference}`}
                        className={[
                          "recovery-result-table-row",
                          "recovery-filter-grid",
                          movement.recovery_status ===
                          "RECUPERADA"
                            ? "recovery-result-row-success"
                            : "recovery-result-row-danger",
                        ].join(" ")}
                      >
                        <div>
                          {movement.bank_reference ||
                            "—"}
                        </div>

                        <div>
                          <strong>
                            {movement.member_number ||
                              "—"}
                          </strong>
                        </div>

                        <div>
                          {movement.name ||
                            "—"}
                        </div>

                        <div className="processing-amount-cell">
                          {formatCurrency(
                            movement.amount,
                          )}
                        </div>

                        <div>
                          <span
                            className={[
                              "recovery-status-badge",
                              movement.recovery_status ===
                              "RECUPERADA"
                                ? "recovery-status-badge-success"
                                : "recovery-status-badge-danger",
                            ].join(
                              " ",
                            )}
                          >
                            {movement.recovery_status ===
                            "RECUPERADA"
                              ? "PAGO / RECUPERADO"
                              : "NÃO PAGO"}
                          </span>
                        </div>

                        <div>
                          <ReasonCodeTooltip
                            code={
                              movement.final_reason_code
                            }
                            description={
                              movement.final_reason_description
                            }
                            accepted={
                              movement.recovery_status ===
                              "RECUPERADA"
                            }
                          />
                        </div>

                        <div className="recovery-conclusion-cell">
                          {
                            movement.conclusion
                          }
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </section>
            ) : null}



          </>
        ) : null}
      </main>
    </div>
  );
}

