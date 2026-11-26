import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import { Toast } from '@heroui/react'
import { ThemeProvider } from './theme/ThemeProvider'
import { routes } from './routes'
import './styles/index.css'

const router = createBrowserRouter(routes)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <Toast.Provider>
        <RouterProvider router={router} />
      </Toast.Provider>
    </ThemeProvider>
  </StrictMode>,
)