import { Fragment } from 'react'

import { splitLinks } from '@/lib/split-links'
import { openExternalUrl } from '@/lib/utils'

export function LinkifiedText({ text }: { readonly text: string }) {
  return (
    <>
      {splitLinks(text).map((segment, index) =>
        segment.href === undefined ? (
          <Fragment key={index}>{segment.text}</Fragment>
        ) : (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all underline underline-offset-2"
            onClick={(event) => {
              event.preventDefault()
              openExternalUrl(segment.href ?? '')
            }}
          >
            {segment.text}
          </a>
        ),
      )}
    </>
  )
}
