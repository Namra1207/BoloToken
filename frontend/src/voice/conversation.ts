// The booking conversation: a structured state machine (not keyword matching). The
// assistant asks for one thing at a time, interprets free speech per state, never
// creates a token until the patient explicitly confirms, and never invents a doctor.

import { apiGet, apiPost } from "@/lib/api";
import type { DoctorMatchResult, DoctorPublic } from "@/lib/types";
import { classifyYesNo, cleanName, detectChangeTarget, extractPhone } from "./intents";

export type Step =
  | "doctor"
  | "confirm_doctor"
  | "name"
  | "phone"
  | "confirm_phone"
  | "review"
  | "done"
  | "family_offer"
  | "finished"
  | "cancelled";

export interface Suggestion {
  label: string;
  kind: "yes" | "no" | "doctor";
  doctorId?: string;
}

export interface Effect {
  reply: string; // translation key
  params?: Record<string, string | number>;
  suggestions?: Suggestion[];
  showDoctorList?: boolean;
}

export interface ConversationData {
  doctorId?: string;
  doctorName?: string;
  patientName?: string;
  phone?: string;
  family?: boolean; // booking another member on an already-confirmed phone number
}

const MAX_ATTEMPTS = 3;

export class Conversation {
  step: Step = "doctor";
  data: ConversationData = {};
  attempts = 0;
  private pendingCandidates: DoctorMatchResult["matches"] = [];
  private language: string;

  constructor(language: string) {
    this.language = language;
  }

  async start(): Promise<Effect> {
    return { reply: "assistantWelcome", params: {}, showDoctorList: true, suggestions: [] };
  }

  /** Doctor chip tapped from the visible list — deterministic, no matching needed. */
  async chooseDoctor(doctor: DoctorPublic): Promise<Effect> {
    this.data.doctorId = doctor.id;
    this.data.doctorName = doctor.name;
    this.step = "confirm_doctor";
    return {
      reply: "confirmDoctor",
      params: { name: doctor.name, specialization: doctor.specialization },
      suggestions: [{ label: "__yes__", kind: "yes" }, { label: "__no__", kind: "no" }],
    };
  }

  async handle(text: string): Promise<Effect> {
    const raw = text.trim();
    if (!raw) return { reply: "engineError" };

    // Global intents: change doctor / cancel work in most states.
    // Only a short, command-like utterance cancels — never free text such as a name
    // that merely contains the word ("Priya Cancel"), and never during name entry.
    const target = detectChangeTarget(raw);
    const shortCommand = raw.split(/\s+/).length <= 3;
    const busy = ["done", "name", "family_offer", "finished"].includes(this.step);
    if (target === "cancel" && shortCommand && !busy) {
      this.step = "cancelled";
      return { reply: "cancelledOk" };
    }

    switch (this.step) {
      case "doctor":
        return this.handleDoctor(raw);
      case "confirm_doctor":
        return this.handleConfirmDoctor(raw);
      case "name":
        return this.handleName(raw);
      case "phone":
        return this.handlePhone(raw);
      case "confirm_phone":
        return this.handleConfirmPhone(raw);
      case "review":
        return this.handleReview(raw);
      case "family_offer":
        return this.handleFamilyOffer(raw);
      default:
        return { reply: "assistantWelcomeSub" };
    }
  }

  private yn(text: string): "yes" | "no" | null {
    return classifyYesNo(text, this.language);
  }

  private async handleDoctor(raw: string): Promise<Effect> {
    if (this.yn(raw) === "yes") return { reply: "whichDoctor", showDoctorList: true };
    const res = await apiPost<DoctorMatchResult>("/voice/match-doctor", { transcript: raw });
    this.pendingCandidates = res.matches;
    if (!res.matches.length) {
      this.attempts += 1;
      if (this.attempts >= MAX_ATTEMPTS) return { reply: "doctorNotFound", showDoctorList: true };
      return { reply: "doctorNotFound", showDoctorList: true };
    }
    if (res.ambiguous && res.matches.length >= 2) {
      return {
        reply: "didYouMean",
        params: { a: res.matches[0].name, b: res.matches[1].name },
        suggestions: res.matches.slice(0, 2).map((m) => ({ label: m.name, kind: "doctor" as const, doctorId: m.id })),
      };
    }
    this.data.doctorId = res.matches[0].id;
    this.data.doctorName = res.matches[0].name;
    this.step = "confirm_doctor";
    return {
      reply: "confirmDoctor",
      params: { name: res.matches[0].name, specialization: res.matches[0].specialization },
      suggestions: [{ label: "__yes__", kind: "yes" }, { label: "__no__", kind: "no" }],
    };
  }

  private async handleConfirmDoctor(raw: string): Promise<Effect> {
    const answer = this.yn(raw);
    if (answer === "yes") {
      this.step = "name";
      return { reply: "askName" };
    }
    if (answer === "no") {
      this.step = "doctor";
      return { reply: "whichDoctor", showDoctorList: true };
    }
    // patient may answer with a different doctor's name instead
    return this.handleDoctor(raw);
  }

  private handleName(raw: string): Promise<Effect> {
    const name = cleanName(raw);
    if (name.length < 2) {
      this.attempts += 1;
      return Promise.resolve({ reply: "askName" });
    }
    this.data.patientName = name;
    if (this.data.family && this.data.phone) { // phone already confirmed for this family
      this.step = "review";
      return Promise.resolve({ reply: "reviewTitle" });
    }
    this.step = "phone";
    return Promise.resolve({ reply: "askPhone" });
  }

  private handlePhone(raw: string): Promise<Effect> {
    const phone = extractPhone(raw);
    if (!phone) {
      this.attempts += 1;
      if (this.attempts >= MAX_ATTEMPTS) return Promise.resolve({ reply: "askPhone" });
      return Promise.resolve({ reply: "phoneInvalid" });
    }
    this.data.phone = phone;
    this.step = "confirm_phone";
    const grouped = `${phone.slice(0, 5)} ${phone.slice(5)}`;
    return Promise.resolve({
      reply: "phoneReadback",
      params: { phone: grouped },
      suggestions: [{ label: "__yes__", kind: "yes" }, { label: "__no__", kind: "no" }],
    });
  }

  private async handleConfirmPhone(raw: string): Promise<Effect> {
    const answer = this.yn(raw);
    if (answer === "yes") {
      this.step = "review";
      return { reply: "reviewTitle" };
    }
    if (detectChangeTarget(raw) === "phone" || answer === "no") {
      this.step = "phone";
      return { reply: "askPhone" };
    }
    return this.handlePhone(raw);
  }

  private async handleReview(raw: string): Promise<Effect> {
    const answer = this.yn(raw);
    if (answer === "yes") {
      this.step = "done";
      return { reply: "bookingDone" };
    }
    const change = detectChangeTarget(raw);
    if (change === "doctor") {
      this.step = "doctor";
      return { reply: "whichDoctor", showDoctorList: true };
    }
    if (change === "name") {
      this.step = "name";
      return { reply: "askName" };
    }
    if (change === "phone") {
      this.step = "phone";
      return { reply: "askPhone" };
    }
    if (answer === "no") {
      return {
        reply: "reviewTitle",
        suggestions: [
          { label: "__doctor__", kind: "doctor" },
        ],
      };
    }
    // Patient said something free-form — maybe a correction with content
    const phone = extractPhone(raw);
    if (phone) return this.handlePhone(raw);
    const name = cleanName(raw);
    if (name.length >= 3 && name.split(" ").length <= 4 && !/\d/.test(name)) {
      this.data.patientName = name;
      this.step = "review";
      return { reply: "reviewTitle" };
    }
    return { reply: "confirmBooking" };
  }

  /** After a token is booked: offer to book another family member on the same phone. */
  offerFamily(): Effect {
    this.step = "family_offer";
    return { reply: "familyOffer", suggestions: [{ label: "__yes__", kind: "yes" }, { label: "__no__", kind: "no" }] };
  }

  startFamily(): Effect {
    this.data = { phone: this.data.phone, family: true };
    this.attempts = 0;
    this.step = "doctor";
    return { reply: "familyWhichDoctor", showDoctorList: true };
  }

  private handleFamilyOffer(raw: string): Promise<Effect> {
    const answer = this.yn(raw);
    if (answer === "yes") return Promise.resolve(this.startFamily());
    if (answer === "no") {
      this.step = "finished";
      return Promise.resolve({ reply: "familyDone" });
    }
    return Promise.resolve(this.offerFamily());
  }

  /** Restart keeping nothing. */
  reset(): void {
    this.step = "doctor";
    this.data = {};
    this.attempts = 0;
    this.pendingCandidates = [];
  }

  get candidates() {
    return this.pendingCandidates;
  }
}

export async function fetchDoctors(): Promise<DoctorPublic[]> {
  return apiGet<DoctorPublic[]>("/doctors");
}
