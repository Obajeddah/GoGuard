/** Shapes shared by the Guard interface, the streaming route and server functions. */

export type GuardRole = "user" | "assistant";

export type GuardMessage = {
  id: string;
  role: GuardRole;
  content: string;
  createdAt: string;
  pageContext?: string | null;
};

export type GuardConversation = {
  id: string;
  title: string;
  preview: string;
  messageCount: number;
  updatedAt: string;
};

export type GuardSuggestion = { label: string; to: string };

export type GuardFeedback = "up" | "down";

export type GuardTicketInput = {
  category: string;
  summary: string;
  priority: "low" | "normal" | "high" | "urgent";
  conversationId?: string | null;
};

export type GuardTicket = {
  reference: string;
  createdAt: string;
  status: string;
};

export type IntelligenceSettings = {
  enabled: boolean;
  provider: string;
  model: string;
  monthlyBudgetGbp: number;
  usdPerGbp: number;
  perSchoolDailyMessages: number;
  perUserHourlyMessages: number;
  maxOutputTokens: number;
  retentionDays: number;
  operationalTools: boolean;
  supportEmail: string;
};

export type KnowledgeRow = {
  id: string;
  orgId: string | null;
  title: string;
  category: string;
  content: string;
  keywords: string[];
  status: "draft" | "published" | "archived";
  source: string | null;
  updatedAt: string;
};

export type IntelligenceOverview = {
  settings: IntelligenceSettings;
  totals: {
    conversations: number;
    messages: number;
    promptTokens: number;
    completionTokens: number;
    costMicros: number;
    costGbp: number;
    todayRequests: number;
    monthRequests: number;
    monthCostMicros: number;
    budgetMicros: number;
    averageLatencyMs: number;
    positiveFeedback: number;
    negativeFeedback: number;
    openTickets: number;
    unanswered: number;
  };
  bySchool: {
    orgId: string;
    name: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    costMicros: number;
    enabled: boolean;
  }[];
  recentQuestions: {
    id: string;
    question: string;
    orgName: string;
    createdAt: string;
    status: string;
  }[];
  recentTickets: {
    id: string;
    reference: string;
    orgName: string;
    category: string;
    summary: string;
    priority: string;
    status: string;
    createdAt: string;
  }[];
  errors: { id: string; code: string; message: string | null; createdAt: string }[];
  access: {
    orgId: string;
    name: string;
    enabled: boolean;
    dailyLimit: number | null;
    note: string | null;
  }[];
};
