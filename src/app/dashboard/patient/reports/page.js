import DashboardLayout from '@/components/layout/DashboardLayout'
import MyReportsView from './MyReportsView'

export const metadata = {
  title: 'Lab Reports - Smile Return',
  description: 'Your lab reports and medical records, shared with your doctors.',
}

export default function MyReportsPage() {
  return (
    <DashboardLayout roleLabel="Patient">
      <MyReportsView />
    </DashboardLayout>
  )
}
