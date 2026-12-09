import type { BugStatus } from './inquiries.ts';
import type { RequestStatus } from './requests.ts';

/**
 * התראות אישיות. לכל סוג יש מבנה נתונים קבוע, והממשק מנסח ממנו את הטקסט.
 * כך אפשר לשנות ניסוח בלי לגעת בנתונים שכבר נשמרו.
 */
export type NotificationPayload =
  | { kind: 'request_status_changed'; requestId: number; title: string; status: RequestStatus; note: string | null; isAuthor: boolean }
  | { kind: 'request_merged'; requestId: number; title: string; targetId: number; targetTitle: string }
  | { kind: 'request_removed'; title: string }
  | { kind: 'rank_up'; level: number; name: string }
  | { kind: 'thread_comment'; targetType: 'request' | 'inquiry'; targetId: number; title: string; isOwner: boolean; fromTeam: boolean }
  | { kind: 'comment_helpful'; targetType: 'request' | 'inquiry'; targetId: number; title: string }
  | { kind: 'comment_moderated'; title: string; action: 'hidden' | 'edited' }
  | { kind: 'inquiry_updated'; inquiryId: number; title: string; change: 'answered' | 'closed' | 'reopened' | 'bug_verified' | 'made_public' | 'made_private' | 'removed' }
  | { kind: 'official_answer'; inquiryId: number; title: string }
  | { kind: 'bug_status_changed'; inquiryId: number; title: string; status: BugStatus }
  | { kind: 'cube_bug_opened'; inquiryId: number; title: string; cubeName: string }
  | { kind: 'cube_bug_comment'; inquiryId: number; title: string; cubeName: string }
  | { kind: 'bug_tagged'; inquiryId: number; title: string; cubeName: string }
  | { kind: 'update_published'; updateId: number; title: string }
  | { kind: 'challenge_completed'; title: string; points: number }
  | { kind: 'achievement_earned'; key: string; name: string }
  | { kind: 'points_adjusted'; delta: number; reason: string };

export type NotificationKind = NotificationPayload['kind'];

export interface NotificationDto {
  id: string;
  createdAt: string;
  read: boolean;
  payload: NotificationPayload;
}

export interface NotificationListDto {
  items: NotificationDto[];
  unreadCount: number;
}
