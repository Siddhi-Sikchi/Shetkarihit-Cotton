-- Group saved advisor messages into conversations. Apply after 003.
alter table public.advisor_messages add column if not exists chat_id uuid;
create index if not exists advisor_messages_chat_time
  on public.advisor_messages(account_id, chat_id, created_at desc);
-- Older messages keep a NULL chat_id and appear together as a previous chat.
