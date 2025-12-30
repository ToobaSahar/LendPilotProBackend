-- Migration: Add unique constraint to prevent duplicate shared_with_user_id per share_token
-- This ensures that each user can only claim a share token once
-- The constraint only applies when shared_with_user_id IS NOT NULL (allowing master records with NULL)

CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_loans_unique_user_per_token 
ON public.shared_loans (share_token, shared_with_user_id) 
WHERE shared_with_user_id IS NOT NULL;

-- This index ensures:
-- 1. Multiple records can have the same share_token (different users claiming)
-- 2. Master records with shared_with_user_id = NULL are allowed
-- 3. Each shared_with_user_id can only appear once per share_token
-- 4. Prevents duplicate claims at the database level









