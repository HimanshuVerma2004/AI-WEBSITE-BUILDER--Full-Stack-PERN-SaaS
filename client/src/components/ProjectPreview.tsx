import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Project } from '../types'
import { iframeScript } from '../assets/assets'
import EditorPanel from './EditorPanel'
import LoaderSteps from './LoaderSteps'

interface ProjectPreviewProps {
  project: Project
  isGenerating: boolean
  device?: 'phone' | 'tablet' | 'desktop'
  showEditorPanel?: boolean
}

export interface ProjectPreviewRef {
  getCode: () => string | undefined
}

const ProjectPreview = forwardRef<ProjectPreviewRef, ProjectPreviewProps>(
  ({ project, isGenerating, device = 'desktop', showEditorPanel = true }, ref) => {
    const iframeRef = useRef<HTMLIFrameElement>(null)
    const [selectedElement, setSelectedElement] = useState<any>(null)

    const resolutions = {
      phone: 'w-[412px]',
      tablet: 'w-[768px]',
      desktop: 'w-full'
    }

    useImperativeHandle(ref, () => ({
      getCode: () => {
        const doc = iframeRef.current?.contentDocument
        if (!doc) return undefined

        // Remove editor artifacts
        doc
          .querySelectorAll('.ai-selected-element,[data-ai-selected]')
          .forEach((el) => {
            el.classList.remove('ai-selected-element')
            el.removeAttribute('data-ai-selected')
            ;(el as HTMLElement).style.outline = ''
          })

        const previewStyle = doc.getElementById('ai-preview-style')
        if (previewStyle) previewStyle.remove()

        const previewScript = doc.getElementById('ai-preview-script')
        if (previewScript) previewScript.remove()

        return doc.documentElement.outerHTML
      }
    }))

    useEffect(() => {
      const handleMessage = (event: MessageEvent) => {
        if (event.data?.type === 'ELEMENT_SELECTED') {
          setSelectedElement(event.data.payload)
        } else if (event.data?.type === 'CLEAR_SELECTION') {
          setSelectedElement(null)
        }
      }

      window.addEventListener('message', handleMessage)
      return () => window.removeEventListener('message', handleMessage)
    }, [])

    const handleUpdate = (updates: any) => {
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          {
            type: 'UPDATE_ELEMENT',
            payload: updates
          },
          '*'
        )
      }
    }

    // 🔥 ROBUST SCRIPT INJECTION (case-insensitive)
    const injectPreview = (html: string) => {
      if (!html) return ''
      if (!showEditorPanel) return html

      if (html.toLowerCase().includes('</body>')) {
        return html.replace(/<\/body>/i, iframeScript + '\n</body>')
      }

      return html + iframeScript
    }

    // 🔥 DEBUG (remove later if you want)
    useEffect(() => {
      console.log('Preview HTML length:', project.current_code?.length)
      console.log(
        'Preview HTML starts with:',
        project.current_code?.slice(0, 50)
      )
    }, [project.current_code])

    return (
      <div className="relative h-full bg-gray-900 flex-1 rounded-xl overflow-hidden max-sm:ml-2">
        {project.current_code ? (
          <>
            <iframe
              key={project.current_code.length} 
              srcDoc={injectPreview(project.current_code)}
              className={`h-full max-sm:w-full ${resolutions[device]} mx-auto transition-all`}
            />

            {showEditorPanel && selectedElement && (
              <EditorPanel
                selectedElement={selectedElement}
                onUpdate={handleUpdate}
                onClose={() => {
                  setSelectedElement(null)
                  iframeRef.current?.contentWindow?.postMessage(
                    { type: 'CLEAR_SELECTION_REQUEST' },
                    '*'
                  )
                }}
              />
            )}
          </>
        ) : (
          isGenerating && <LoaderSteps />
        )}
      </div>
    )
  }
)

export default ProjectPreview
