import { FC, useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { api } from '../api'
import { LEAD_FIELDS, LeadFieldKey } from '../utils/leadFields'
import { filterFields, findOpenToken, getBestMatchIndex, replaceWithToken } from '../utils/templateEditing'
import { FIELD_PICKER_LIST_ID, FieldPicker, getFieldOptionId } from './FieldPicker'

interface MessageTemplateModalProps {
  isOpen: boolean
  onClose: () => void
  selectedLeadIds: number[]
  selectedLeadsCount: number
}

interface PickerState {
  // Opened with the "Insert field" button, or by typing "{" in the template.
  source: 'button' | 'typing'
  query: string
  activeIndex: number
}

export const MessageTemplateModal: FC<MessageTemplateModalProps> = ({
  isOpen,
  onClose,
  selectedLeadIds,
  selectedLeadsCount,
}) => {
  const [template, setTemplate] = useState('')
  const [picker, setPicker] = useState<PickerState | null>(null)
  const [generationResult, setGenerationResult] = useState<{
    success: boolean
    generatedCount: number
    errors: Array<{ leadId: number; leadName: string; error: string }>
  } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const queryClient = useQueryClient()

  const generateMessagesMutation = useMutation({
    mutationFn: async (data: { leadIds: number[]; template: string }) => api.leads.generateMessages(data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['leads', 'getMany'] })
      setGenerationResult(result)

      if (result.errors.length === 0) {
        const message =
          result.generatedCount === 1
            ? `Successfully generated message for ${result.generatedCount} lead`
            : `Successfully generated messages for ${result.generatedCount} leads`
        toast.success(message)
        onClose()
        setTemplate('')
        setGenerationResult(null)
      } else {
        const successMessage =
          result.generatedCount === 1
            ? `Generated message for ${result.generatedCount} lead`
            : `Generated messages for ${result.generatedCount} leads`
        const errorMessage =
          result.errors.length === 1
            ? `${result.errors.length} lead had errors`
            : `${result.errors.length} leads had errors`
        if (result.generatedCount === 0) {
          toast.error(`No messages generated: ${errorMessage}. Check details below.`)
        } else {
          toast.success(`${successMessage}, but ${errorMessage}. Check details below.`)
        }
      }
    },
    onError: () => {
      toast.error('Failed to generate messages. Please try again.')
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (template.trim() && selectedLeadIds.length > 0) {
      setPicker(null)
      setGenerationResult(null)

      generateMessagesMutation.mutate({
        leadIds: selectedLeadIds,
        template: template.trim(),
      })
    }
  }

  const handleClose = useCallback(() => {
    if (!generateMessagesMutation.isPending) {
      onClose()
      setTemplate('')
      setPicker(null)
      setGenerationResult(null)
    }
  }, [generateMessagesMutation.isPending, onClose])

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      handleClose()
    }
  }

  useEffect(() => {
    const handleEscapeKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !e.defaultPrevented) {
        handleClose()
      }
    }

    if (isOpen) {
      document.addEventListener('keydown', handleEscapeKey)
      document.body.style.overflow = 'hidden'
    }

    return () => {
      document.removeEventListener('keydown', handleEscapeKey)
      document.body.style.overflow = 'unset'
    }
  }, [isOpen, handleClose])

  // Separate from the effect above, which can re-run while the user is typing in the field search.
  useEffect(() => {
    if (isOpen) textareaRef.current?.focus()
  }, [isOpen])

  const pickerFields = picker ? filterFields(LEAD_FIELDS, picker.query) : []

  const openPicker = (source: PickerState['source'], query: string) => {
    setPicker({ source, query, activeIndex: getBestMatchIndex(filterFields(LEAD_FIELDS, query), query) })
  }

  const handleTemplateChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart } = e.target
    setTemplate(value)

    // Typing "{" opens the picker; it then follows the token until it is closed or dismissed.
    const token = findOpenToken(value, selectionStart)
    if (token && (token.query === '' || picker?.source === 'typing')) {
      openPicker('typing', token.query)
    } else {
      setPicker(null)
    }
  }

  // Close the picker when the caret leaves the token it was opened for.
  const handleTemplateSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart } = e.currentTarget
    if (picker?.source === 'typing' && !findOpenToken(value, selectionStart)) setPicker(null)
  }

  const insertField = (key: LeadFieldKey) => {
    const textarea = textareaRef.current
    if (!textarea || !picker) return

    const selection = { start: textarea.selectionStart, end: textarea.selectionEnd }
    const token = picker.source === 'typing' ? findOpenToken(template, selection.start) : null
    const { text, caret } = replaceWithToken(template, token ?? selection, key)
    setTemplate(text)
    setPicker(null)

    setTimeout(() => {
      textarea.focus()
      textarea.setSelectionRange(caret, caret)
    }, 0)
  }

  const handlePickerKeyDown = (e: React.KeyboardEvent) => {
    if (!picker || e.nativeEvent.isComposing) return

    if (e.key === 'Escape') {
      // Also tells the modal's own Escape handler to stay open.
      e.preventDefault()
      setPicker(null)
      textareaRef.current?.focus()
      return
    }

    if (pickerFields.length === 0) {
      // Enter in the search box must not submit the form.
      if (e.key === 'Enter' && picker.source === 'button') e.preventDefault()
      return
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      const activeIndex = (picker.activeIndex + step + pickerFields.length) % pickerFields.length
      setPicker({ ...picker, activeIndex })
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      e.preventDefault()
      insertField(pickerFields[picker.activeIndex].key)
    }
  }

  if (!isOpen) return null

  const modalContent = (
    <div
      className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50"
      onClick={handleBackdropClick}
    >
      <div
        className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-semibold text-gray-900">
              Generate Messages for {selectedLeadsCount} Lead{selectedLeadsCount !== 1 ? 's' : ''}
            </h2>
            <button
              onClick={handleClose}
              disabled={generateMessagesMutation.isPending}
              className="text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-50"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="message-template" className="block text-sm font-medium text-gray-700 mb-2">
                Message Template
              </label>
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => (picker?.source === 'button' ? setPicker(null) : openPicker('button', ''))}
                  aria-expanded={picker?.source === 'button'}
                  className="inline-flex items-center px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
                >
                  Insert field
                </button>
                <textarea
                  ref={textareaRef}
                  id="message-template"
                  value={template}
                  onChange={handleTemplateChange}
                  onSelect={handleTemplateSelect}
                  onKeyDown={handlePickerKeyDown}
                  onMouseDown={() => picker?.source === 'button' && setPicker(null)}
                  aria-autocomplete="list"
                  aria-controls={picker ? FIELD_PICKER_LIST_ID : undefined}
                  aria-activedescendant={
                    picker && pickerFields[picker.activeIndex]
                      ? getFieldOptionId(pickerFields[picker.activeIndex].key)
                      : undefined
                  }
                  placeholder="Enter your message template here. Use {fieldName} to insert dynamic values.&#10;&#10;Example: Hi {firstName}, I noticed you work at {companyName} as a {jobTitle}. Would you be interested in..."
                  className="w-full h-32 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none"
                  required
                />
                {picker && (
                  <FieldPicker
                    fields={pickerFields}
                    activeIndex={picker.activeIndex}
                    query={picker.query}
                    showSearch={picker.source === 'button'}
                    onQueryChange={(query) => openPicker('button', query)}
                    onKeyDown={handlePickerKeyDown}
                    onSelect={insertField}
                  />
                )}
              </div>
              <p className="mt-2 text-sm text-gray-500">
                Type {'{'} or use "Insert field" to add dynamic values (e.g., {`{firstName}`}). If a field is
                missing for a lead, an error will be shown and no message will be generated for that lead.
              </p>
            </div>

            {generationResult && (
              <div className="space-y-4">
                {generationResult.generatedCount > 0 && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                    <div className="flex items-center">
                      <svg
                        className="w-5 h-5 text-green-600 mr-3"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <span className="text-sm font-medium text-green-800">
                        Successfully generated messages for {generationResult.generatedCount} lead
                        {generationResult.generatedCount !== 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>
                )}

                {generationResult.errors.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                    <div className="flex items-start">
                      <svg
                        className="w-5 h-5 text-red-600 mr-3 mt-0.5 flex-shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <div className="flex-1">
                        <h4 className="text-sm font-medium text-red-800 mb-2">
                          Failed to generate messages for {generationResult.errors.length} lead
                          {generationResult.errors.length !== 1 ? 's' : ''}:
                        </h4>
                        <div className="space-y-1">
                          {generationResult.errors.map((error, index) => (
                            <div key={index} className="text-sm text-red-700">
                              <span className="font-medium">{error.leadName}</span>: {error.error}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end space-x-3">
              <button
                type="button"
                onClick={handleClose}
                disabled={generateMessagesMutation.isPending}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {generationResult ? 'Close' : 'Cancel'}
              </button>
              {(!generationResult || generationResult.errors.length > 0) && (
                <button
                  type="submit"
                  disabled={!template.trim() || generateMessagesMutation.isPending}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 border border-transparent rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {generateMessagesMutation.isPending ? (
                    <>
                      <svg
                        className="animate-spin -ml-1 mr-2 h-4 w-4 text-white inline"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        ></circle>
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        ></path>
                      </svg>
                      Generating...
                    </>
                  ) : generationResult ? (
                    'Try Again'
                  ) : (
                    'Generate Messages'
                  )}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  )

  return createPortal(modalContent, document.body)
}
