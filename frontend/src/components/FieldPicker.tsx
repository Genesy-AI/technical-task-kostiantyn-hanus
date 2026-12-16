import { FC, KeyboardEvent, useEffect, useRef } from 'react'
import { LeadField, LeadFieldKey } from '../utils/leadFields'

export const FIELD_PICKER_LIST_ID = 'field-picker-list'
export const getFieldOptionId = (key: LeadFieldKey) => `field-picker-option-${key}`

interface FieldPickerProps {
  // Already filtered by `query`. Fields of the same group must be next to each other.
  fields: LeadField[]
  activeIndex: number
  query: string
  // Hidden when the user filters by typing in the template itself.
  showSearch: boolean
  onQueryChange: (query: string) => void
  onKeyDown: (e: KeyboardEvent) => void
  onSelect: (key: LeadFieldKey) => void
}

export const FieldPicker: FC<FieldPickerProps> = ({
  fields,
  activeIndex,
  query,
  showSearch,
  onQueryChange,
  onKeyDown,
  onSelect,
}) => {
  const activeOptionRef = useRef<HTMLDivElement>(null)
  const activeKey = fields[activeIndex]?.key
  const groups = [...new Set(fields.map((field) => field.group))]

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeKey])

  return (
    <div className="border border-gray-200 rounded-md shadow-sm overflow-hidden">
      {showSearch && (
        <input
          type="text"
          role="combobox"
          aria-label="Search fields"
          aria-expanded
          aria-autocomplete="list"
          aria-controls={FIELD_PICKER_LIST_ID}
          aria-activedescendant={activeKey && getFieldOptionId(activeKey)}
          autoFocus
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search fields..."
          className="w-full px-3 py-2 text-sm border-b border-gray-200 focus:outline-none"
        />
      )}
      <div
        id={FIELD_PICKER_LIST_ID}
        role="listbox"
        aria-label="Fields"
        className="max-h-48 overflow-y-auto py-1"
      >
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group}>
            <div
              aria-hidden
              className="px-3 pt-2 pb-1 text-xs font-medium text-gray-500 uppercase tracking-wider"
            >
              {group}
            </div>
            {fields
              .filter((field) => field.group === group)
              .map(({ key, label }) => (
                <div
                  key={key}
                  id={getFieldOptionId(key)}
                  ref={key === activeKey ? activeOptionRef : undefined}
                  role="option"
                  aria-selected={key === activeKey}
                  // Keep focus, and therefore the caret, where it is.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelect(key)}
                  className={`flex items-center justify-between px-3 py-1.5 text-sm cursor-pointer ${
                    key === activeKey ? 'bg-blue-100 text-blue-900' : 'text-gray-900 hover:bg-gray-100'
                  }`}
                >
                  <span>{label}</span>
                  <span className="text-xs text-gray-500">{`{${key}}`}</span>
                </div>
              ))}
          </div>
        ))}
        {fields.length === 0 && (
          <div className="px-3 py-2 text-sm text-gray-500">No fields match "{query}"</div>
        )}
      </div>
    </div>
  )
}
