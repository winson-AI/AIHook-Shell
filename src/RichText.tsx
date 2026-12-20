import { tr } from './i18n'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
export default function Rich({ text }: { text: string }) {
  return (
    <div className="rich">
      <Markdown
        remarkPlugins={[gfm]}
        components={{
          img: ({ alt }) => (
            <span>
              {tr('[图片', '[Image')} {alt}]
            </span>
          ),
          a: ({ href, children }) =>
            /^https?:\/\//.test(href || '') ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
