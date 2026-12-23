import { useAuth } from '@clerk/react'
import React from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import Loader from './Loader'

const ProtectedRoute = () => {
  const {pathname} = useLocation()
  const {isLoaded, isSignedIn, userId} = useAuth()

  if(!isLoaded){
    return <Loader text='Authenticating...' />
  }

  if(!isSignedIn){
    return <Navigate to={`/login?redirect_url=${encodeURIComponent(pathname)}`} replace />
  }

  return <Outlet key={`${userId}:${pathname}`} />
}

export default ProtectedRoute
