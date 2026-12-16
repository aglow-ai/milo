import { RouterProvider } from 'react-router';
import { ToastProvider } from './components/Toast.js';
import { router } from './router.js';

export default function App() {
  return (
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  );
}
