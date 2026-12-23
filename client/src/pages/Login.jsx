import { SignIn, SignUp, useUser } from '@clerk/react';
import React from 'react'
import { Navigate, useSearchParams } from 'react-router-dom';

const Login = ({ mode = "login" }) => {

  const isRegister = mode === "register";
  const { isLoaded, isSignedIn } = useUser()

  const [params] = useSearchParams()
  const path = params.get('redirect_url') || ''
  const target = /^\/(meeting\/[a-z]{3}-[a-z]{3}-[a-z]{3}|sessions|pricing)$/.test(path) ? path : '/dashboard'
  const suffix = '?redirect_url=' + encodeURIComponent(target)
  if(isLoaded && isSignedIn){
    return <Navigate to={target} replace />
  }

  return (
    <div className="min-h-screen w-full bg-[url('/login_bg.png')] text-slate-800 p-4
    md:p-6 lg:p-8 flex items-center justify-center">
      <div className='w-full flex justify-center py-2'>
        {isRegister ? (
          <SignUp routing="path" path='/register' signInUrl={'/login'+suffix}
          fallbackRedirectUrl={target} />
        ):(
          <SignIn routing="path" path='/login' signUpUrl={'/register'+suffix}
          fallbackRedirectUrl={target} />
        )}
      </div>
    </div>
  )
}

export default Login
