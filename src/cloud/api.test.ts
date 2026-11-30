import { describe, expect, it } from 'vitest'
import { projectUrl } from './api'

describe('projectUrl', () => {
  it('takes the project URL however the dashboard gave it', () => {
    expect(projectUrl('https://abcd.supabase.co')).toBe('https://abcd.supabase.co')
    expect(projectUrl(' https://abcd.supabase.co/\n')).toBe('https://abcd.supabase.co')
    expect(projectUrl('https://abcd.supabase.co/rest/v1/')).toBe('https://abcd.supabase.co')
    expect(projectUrl('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321')
  })
})
