import { createClient as createServerClient } from '../utils/supabase/server'

export const getUser = async () => {
  const supabase = await createServerClient()
  const { data, error } = await supabase.auth.getUser()
  return { data, error }
}