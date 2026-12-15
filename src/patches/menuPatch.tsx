import { afterPatch, findInReactTree, getReactRoot } from "@decky/ui"
import { FC, useEffect, useState } from "react"
import { FaDiscord } from "react-icons/fa"
import { DiscordPanel } from "../components/DiscordPanel"

let inlineOpen = false
const listeners = new Set<(v: boolean) => void>()
const setInline = (v: boolean) => { inlineOpen = v; listeners.forEach((l) => l(v)) }
const useInline = () => {
    const [v, setV] = useState(inlineOpen)
    useEffect(() => { listeners.add(setV); return () => { listeners.delete(setV) } }, [])
    return v
}

const getReactTree = () => getReactRoot(document.getElementById('root') as any)

let innerItemComponent: FC<any> | null = null
const findInnerItemComponent = () => {
    if (innerItemComponent) return innerItemComponent
    const nav = findInReactTree(getReactTree(), (n: any) => n?.memoizedProps?.navID == 'MainNavMenuContainer')
    let found: any = null
    const walk = (f: any, d: number) => {
        if (!f || d > 45 || found) return
        const p = f.memoizedProps
        if (p && p.route && p.label && f.child?.memoizedProps?.action) { found = f.child.type; return }
        walk(f.child, d + 1); walk(f.sibling, d)
    }
    walk(nav?.return, 0)
    innerItemComponent = found
    return found
}

const DiscordMenuItem: FC<{ fallback: FC<any> }> = ({ fallback: Fallback }) => {
    const Inner = findInnerItemComponent()
    if (Inner) return <Inner label="Discord" icon={<FaDiscord />} action={() => setInline(true)} active={false} />
    return <Fallback route="/deckcord" label="Discord" icon={<FaDiscord />} />
}

const MenuSwitch: FC<{ items: any[] }> = ({ items }) => {
    const open = useInline()
    if (open) return <div style={{ width: "100%", padding: "0 4px", boxSizing: "border-box" }}><DiscordPanel autoFocus onExit={() => setInline(false)} /></div>
    return <>{items}</>
}

export const closeInlineDiscord = () => setInline(false)

export const patchMenu = () => {
    const menuNode = findInReactTree(getReactTree(), (node: { memoizedProps: { navID: string } }) => node?.memoizedProps?.navID == 'MainNavMenuContainer')
    if (!menuNode || !menuNode.return?.type) {
        console.log('Deckcord: failed to find main menu root node.')
        return () => { }
    }
    const orig = menuNode.return.type
    let patchedInnerMenu: any
    const menuWrapper = (props: any) => {
        const ret = orig(props)
        if (!ret?.props?.children?.props?.children?.[0]?.type) return ret
        if (patchedInnerMenu) {
            ret.props.children.props.children[0].type = patchedInnerMenu
        } else {
            afterPatch(ret.props.children.props.children[0], 'type', (_: any, ret: any) => {
                const isMenuItemElt = (e: any) => e?.props?.label && e.props.route && e.type?.toString
                const menuItems = findInReactTree(ret, (node: any[]) => Array.isArray(node) && node.some(isMenuItemElt)) as Array<any>
                if (!menuItems || menuItems.some((e: any) => e?.key === 'deckcord-switch')) return ret
                const first = menuItems.find(isMenuItemElt)
                const libraryIdx = menuItems.findIndex((e: any) => e?.props?.route === '/library')
                const all = [...menuItems]
                all.splice(libraryIdx >= 0 ? libraryIdx + 1 : 2, 0, <DiscordMenuItem key="deckcord" fallback={first.type} />)
                menuItems.length = 0
                menuItems.push(<MenuSwitch key="deckcord-switch" items={all} />)
                return ret
            })
            patchedInnerMenu = ret.props.children.props.children[0].type
        }
        return ret
    }
    menuNode.return.type = menuWrapper
    if (menuNode.return.alternate) menuNode.return.alternate.type = menuNode.return.type

    return () => {
        menuNode.return.type = orig
        if (menuNode.return.alternate) menuNode.return.alternate.type = orig
    }
}
