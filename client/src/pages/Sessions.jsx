import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeftIcon } from 'lucide-react'
import { useAuth } from '@clerk/react'
import toast from 'react-hot-toast'
import api from '../config/api'
import EmptySessions from '../components/sessions/EmptySessions'
import SessionCard from '../components/sessions/SessionCard'
import SessionDetailModal from '../components/sessions/SessionDetailModal'
import Loader from '../components/Loader'

export const Sessions = () => {
  const [before, setBefore] = useState(null)
  const [next, setNext] = useState(null)
  const [pending, setPending] = useState(false)
  const [sessions, setSessions] = useState([])
  const [selectedSession, setSelectedSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const navigate = useNavigate()
  const { isLoaded, isSignedIn, getToken } = useAuth()

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return

    let cancelled = false

    const fetchSessions = async () => {
      try {
        const token = await getToken()
        if (!token) {
          throw new Error('Could not get an authentication token.')
        }

        const { data } = await api.get('/api/meetings/sessions', {
          params:{before},
          headers: { Authorization: `Bearer ${token}` },
        })

        if (!cancelled) {
          setSessions(prev => before ? [...prev,...data.meetings] : data.meetings)
          setNext(data.nextBefore)
          setLoadError('')
        }
      } catch (error) {
        if (!cancelled) {
          const message = error.response?.data?.error || error.message || 'Failed to load meeting sessions'
          setLoadError(message)
          toast.error(message)
        }
      } finally {
        if (!cancelled) {
          setPending(false)
          setLoading(false)
        }
      }
    }

    fetchSessions()
    return () => {
      cancelled = true
    }
  }, [isLoaded, isSignedIn, getToken, before])

  const openSessionDetails = async (meetingId, older = null) => {
    if (pending) return
    setPending(true)
    try {
      const token = await getToken()
      if (!token) {
        throw new Error('Could not get an authentication token.')
      }

      const { data } = await api.get(`/api/meetings/sessions/${encodeURIComponent(meetingId)}`, {
        params:{before:older},
        headers: { Authorization: `Bearer ${token}` },
      })
      setSelectedSession(prev => {
        if (!older) return data.meeting
        if (prev?.meetingId !== meetingId) return prev
        return {...prev,nextBefore:data.meeting.nextBefore,messages:[...data.meeting.messages,...prev.messages]}
      })
    } catch (error) {
      toast.error(error.response?.data?.error || error.message || 'Could not fetch session details')
    } finally {
      setPending(false)
    }
  }

  if (loading) {
    return <Loader text='Loading meeting history...' />
  }

  return (
    <main className='flex-1 max-w-7xl w-full mx-auto p-6 md:p-12'>
      <Link to="/dashboard" className='flex items-center text-sm gap-1 mb-4 text-slate-500
      hover:text-slate-900 transition-colors'>
        <ArrowLeftIcon size={14} /> Go to Dashboard
      </Link>
      <div className='mb-8'>
        <h1 className='text-3xl font-medium tracking-tight text-slate-900'>
          Meeting sessions.
        </h1>
        <p className='text-sm text-slate-500 mt-1'>Review your past and active meeting history, participant logs, and chat transcripts. </p>
      </div>

      {loadError ? (
        <p role="alert" className='text-sm text-rose-600'>{loadError}</p>
      ) : sessions.length === 0 ? (
        <EmptySessions />
      ) : (
        <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'>
          {sessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              onOpenDetails={openSessionDetails}
              onRejoin={(meetingId) => navigate(`/meeting/${meetingId}`)}
            />
          ))}
        </div>
      )}

      {next && <button disabled={pending} className="mt-4 text-primary" onClick={()=>{setPending(true);setBefore(next)}}>Load more sessions</button>}
      <SessionDetailModal
        pending={pending}
        onOlder={openSessionDetails}
        key={selectedSession?.meetingId || 'no-session'}
        session={selectedSession}
        onClose={() => setSelectedSession(null)}
      />
    </main>
  )
}
