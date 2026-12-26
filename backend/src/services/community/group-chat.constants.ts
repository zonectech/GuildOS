export const GROUP_CHAT_ATTENDEE_STATUSES = ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'] as const;

export const GROUP_CHAT_REACTION_EMOJIS = ['👍', '❤️', '🔥', '😂', '🎉'] as const;

const ROLE_LABELS: Record<string, string> = {
  FOUNDER: 'Owner',
  PRESIDENT: 'Admin',
  VICE_PRESIDENT: 'Admin',
  SECRETARY: 'Admin',
  TREASURER: 'Admin',
  COORDINATOR: 'Admin',
  ORGANIZER: 'Organizer',
  HOST: 'Host',
  VOLUNTEER: 'Volunteer',
  MEMBER: 'Member',
};

export function groupChatRoleLabel(role?: string) {
  const key = String(role ?? '').trim().toUpperCase();
  return ROLE_LABELS[key] ?? 'Member';
}
