import type { Repo } from "./types.ts";

/** TODO: implemented by the repo agent. */
export class LocalRepo implements Repo {
  readonly mode = "demo" as const;
  getAuth(): never { throw new Error("TODO LocalRepo.getAuth"); }
  signIn(): never { throw new Error("TODO LocalRepo.signIn"); }
  signUp(): never { throw new Error("TODO LocalRepo.signUp"); }
  signOut(): never { throw new Error("TODO LocalRepo.signOut"); }
  requestPasswordReset(): never { throw new Error("TODO LocalRepo.requestPasswordReset"); }
  updatePassword(): never { throw new Error("TODO LocalRepo.updatePassword"); }
  load(): never { throw new Error("TODO LocalRepo.load"); }
  loadBusy(): never { throw new Error("TODO LocalRepo.loadBusy"); }
  insert(): never { throw new Error("TODO LocalRepo.insert"); }
  update(): never { throw new Error("TODO LocalRepo.update"); }
  remove(): never { throw new Error("TODO LocalRepo.remove"); }
  saveProfile(): never { throw new Error("TODO LocalRepo.saveProfile"); }
  createGroup(): never { throw new Error("TODO LocalRepo.createGroup"); }
  updateGroup(): never { throw new Error("TODO LocalRepo.updateGroup"); }
  resetInvite(): never { throw new Error("TODO LocalRepo.resetInvite"); }
  setInviteEnabled(): never { throw new Error("TODO LocalRepo.setInviteEnabled"); }
  inviteInfo(): never { throw new Error("TODO LocalRepo.inviteInfo"); }
  joinGroup(): never { throw new Error("TODO LocalRepo.joinGroup"); }
  addManagedMember(): never { throw new Error("TODO LocalRepo.addManagedMember"); }
  updateMember(): never { throw new Error("TODO LocalRepo.updateMember"); }
  removeMember(): never { throw new Error("TODO LocalRepo.removeMember"); }
  leaveGroup(): never { throw new Error("TODO LocalRepo.leaveGroup"); }
  deleteGroup(): never { throw new Error("TODO LocalRepo.deleteGroup"); }
  addCalendarUrl(): never { throw new Error("TODO LocalRepo.addCalendarUrl"); }
  syncCalendars(): never { throw new Error("TODO LocalRepo.syncCalendars"); }
  importIcsFile(): never { throw new Error("TODO LocalRepo.importIcsFile"); }
  syncNotifications(): never { throw new Error("TODO LocalRepo.syncNotifications"); }
  savePushSubscription(): never { throw new Error("TODO LocalRepo.savePushSubscription"); }
  removePushSubscription(): never { throw new Error("TODO LocalRepo.removePushSubscription"); }
  sendTestReminder(): never { throw new Error("TODO LocalRepo.sendTestReminder"); }
  calendarFeed(): never { throw new Error("TODO LocalRepo.calendarFeed"); }
  exportAll(): never { throw new Error("TODO LocalRepo.exportAll"); }
  resetDemo(): never { throw new Error("TODO LocalRepo.resetDemo"); }
  onAuthChange(): never { throw new Error("TODO LocalRepo.onAuthChange"); }
  subscribe(): never { throw new Error("TODO LocalRepo.subscribe"); }
}
