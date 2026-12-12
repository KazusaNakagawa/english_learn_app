import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router'
import AppLayout from '@/components/layout/AppLayout'
import WordListPage from '@/pages/WordListPage'
import SentenceListPage from '@/pages/SentenceListPage'
import ArchivePage from '@/pages/ArchivePage'
import AddPage from '@/pages/AddPage'
import EditPage from '@/pages/EditPage'
import TrashPage from '@/pages/TrashPage'
import SettingsPage from '@/pages/SettingsPage'
import PronunciationPage from '@/pages/PronunciationPage'
import PromptPresetsPage from '@/pages/presets/PromptPresetsPage'
import PresetEditPage from '@/pages/presets/PresetEditPage'
import { PrivacyPolicyPage, TermsOfServicePage } from '@/pages/legal/LegalPage'

// Developer Tools (/poc) are built only when web/.env sets VITE_DEV_TOOLS=true.
// The comparison must stay written out here: Vite replaces the variable at build
// time, so with the flag off the branch is dead code and Rollup drops the
// import, and the deployed bundle has no PoC chunk at all.
const PocPage = import.meta.env.VITE_DEV_TOOLS === 'true'
  ? lazy(() => import('@/pages/PocPage'))
  : null

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<WordListPage />} />
        <Route path="/words/:id/sentences" element={<SentenceListPage />} />
        <Route path="/words/:id/pronunciation/:sentenceId" element={<PronunciationPage />} />
        <Route path="/words/:id/edit" element={<EditPage />} />
        <Route path="/archive" element={<ArchivePage />} />
        <Route path="/add" element={<AddPage />} />
        <Route path="/trash" element={<TrashPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/presets" element={<PromptPresetsPage />} />
        <Route path="/settings/presets/new" element={<PresetEditPage />} />
        <Route path="/settings/presets/:id" element={<PresetEditPage />} />
        <Route path="/settings/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/settings/terms" element={<TermsOfServicePage />} />
      </Route>
      {PocPage && (
        <Route path="/poc" element={<Suspense fallback={null}><PocPage /></Suspense>} />
      )}
    </Routes>
  )
}

export default App
