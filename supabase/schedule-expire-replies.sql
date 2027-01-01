-- Starts the daily retention job (amendment 1 section 4.4). It deletes data on a live
-- database, so it is not a migration: an operator runs it after approval.
create extension if not exists pg_cron;
select cron.schedule('expire-replies', '17 3 * * *', 'select public.expire_replies()');
-- To stop it: select cron.unschedule('expire-replies');
