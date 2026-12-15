import type { Repo } from "./types.ts";

/** TODO: implemented by the repo agent. */
export class SupabaseRepo implements Repo {
  readonly mode = "supabase" as const;
  constructor(url: string, key: string) { void url; void key; }
  getAuth(): never { throw new Error("TODO SupabaseRepo.getAuth"); }
  signIn(): never { throw new Error("TODO SupabaseRepo.signIn"); }
  signUp(): never { throw new Error("TODO SupabaseRepo.signUp"); }
  signOut(): never { throw new Error("TODO SupabaseRepo.signOut"); }
  requestPasswordReset(): never { throw new Error("TODO SupabaseRepo.requestPasswordReset"); }
  updatePassword(): never { throw new Error("TODO SupabaseRepo.updatePassword"); }
  load(): never { throw new Error("TODO SupabaseRepo.load"); }
  loadBusy(): never { throw new Error("TODO SupabaseRepo.loadBusy"); }
  insert(): never { throw new Error("TODO SupabaseRepo.insert"); }
  update(): never { throw new Error("TODO SupabaseRepo.update"); }
  remove(): never { throw new Error("TODO SupabaseRepo.remove"); }
  saveProfile(): never { throw new Error("TODO SupabaseRepo.saveProfile"); }
  createGroup(): never { throw new Error("TODO SupabaseRepo.createGroup"); }
  updateGroup(): never { throw new Error("TODO SupabaseRepo.updateGroup"); }
  resetInvite(): never { throw new Error("TODO SupabaseRepo.resetInvite"); }
  setInviteEnabled(): never { throw new Error("TODO SupabaseRepo.setInviteEnabled"); }
  inviteInfo(): never { throw new Error("TODO SupabaseRepo.inviteInfo"); }
  joinGroup(): never { throw new Error("TODO SupabaseRepo.joinGroup"); }
  addManagedMember(): never { throw new Error("TODO SupabaseRepo.addManagedMember"); }
  updateMember(): never { throw new Error("TODO SupabaseRepo.updateMember"); }
  removeMember(): never { throw new Error("TODO SupabaseRepo.removeMember"); }
  leaveGroup(): never { throw new Error("TODO SupabaseRepo.leaveGroup"); }
  deleteGroup(): never { throw new Error("TODO SupabaseRepo.deleteGroup"); }
  addCalendarUrl(): never { throw new Error("TODO SupabaseRepo.addCalendarUrl"); }
  syncCalendars(): never { throw new Error("TODO SupabaseRepo.syncCalendars"); }
  importIcsFile(): never { throw new Error("TODO SupabaseRepo.importIcsFile"); }
  syncNotifications(): never { throw new Error("TODO SupabaseRepo.syncNotifications"); }
  savePushSubscription(): never { throw new Error("TODO SupabaseRepo.savePushSubscription"); }
  removePushSubscription(): never { throw new Error("TODO SupabaseRepo.removePushSubscription"); }
  sendTestReminder(): never { throw new Error("TODO SupabaseRepo.sendTestReminder"); }
  calendarFeed(): never { throw new Error("TODO SupabaseRepo.calendarFeed"); }
  exportAll(): never { throw new Error("TODO SupabaseRepo.exportAll"); }
  resetDemo(): never { throw new Error("TODO SupabaseRepo.resetDemo"); }
  onAuthChange(): never { throw new Error("TODO SupabaseRepo.onAuthChange"); }
  subscribe(): never { throw new Error("TODO SupabaseRepo.subscribe"); }
}
