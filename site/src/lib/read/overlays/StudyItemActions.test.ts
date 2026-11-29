// @vitest-environment happy-dom
import {afterEach,expect,it,vi} from 'vitest';
import {mount,unmount,flushSync} from 'svelte';
import StudyItemActions from './StudyItemActions.svelte';
import {StudyReactions} from '../study-reactions.svelte';
const components: ReturnType<typeof mount>[]=[];
afterEach(async()=>{for(const component of components.splice(0))await unmount(component);vi.unstubAllGlobals();document.body.innerHTML='';});
function render(reactions=new StudyReactions()){
 const target=document.createElement('div');document.body.append(target);
 components.push(mount(StudyItemActions,{target,props:{reactions,itemKey:'stable-source',title:'Historical context',text:'A source excerpt.',reference:'John 3:16',url:'https://example.com/source'}}));flushSync();return target;
}
it('shares like/save choices across copies of an item and keeps readers isolated',()=>{
 const reactions=new StudyReactions();const first=render(reactions),second=render(reactions),other=render();
 (first.querySelector('[aria-label="Like Historical context"]') as HTMLButtonElement).click();
 (first.querySelector('[aria-label="Save Historical context"]') as HTMLButtonElement).click();flushSync();
 expect(second.querySelector('[aria-label="Unlike Historical context"]')?.getAttribute('aria-pressed')).toBe('true');
 expect(second.querySelector('[aria-label="Unsave Historical context"]')?.getAttribute('aria-pressed')).toBe('true');
 expect(other.querySelector('[aria-label="Like Historical context"]')?.getAttribute('aria-pressed')).toBe('false');
 (second.querySelector('[aria-label="Unlike Historical context"]') as HTMLButtonElement).click();flushSync();expect(reactions.liked.size).toBe(0);
});
it('opens native sharing with the excerpt, reference and source, without copying on cancellation',async()=>{
 const share=vi.fn().mockRejectedValue({name:'AbortError'}),writeText=vi.fn();vi.stubGlobal('navigator',{share,clipboard:{writeText}});
 const root=render();(root.querySelector('[aria-label="Share Historical context"]') as HTMLButtonElement).click();
 await vi.waitFor(()=>expect(share).toHaveBeenCalledWith({title:'Historical context',text:'A source excerpt.\n\nJohn 3:16',url:'https://example.com/source'}));
 expect(writeText).not.toHaveBeenCalled();expect(root.querySelector('textarea')).toBeNull();
});
it('copies an item when native sharing is unavailable',async()=>{
 const writeText=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('navigator',{clipboard:{writeText}});const root=render();
 (root.querySelector('[aria-label="Share Historical context"]') as HTMLButtonElement).click();
 await vi.waitFor(()=>expect(root.textContent).toContain('Item copied for sharing.'));
 expect(writeText).toHaveBeenCalledWith('Historical context\n\nA source excerpt.\n\nJohn 3:16\n\nhttps://example.com/source');
});
it('offers selectable text when both native sharing and clipboard fail',async()=>{
 vi.stubGlobal('navigator',{share:vi.fn().mockRejectedValue({name:'NotAllowedError'}),clipboard:{writeText:vi.fn().mockRejectedValue(new Error('Denied'))}});const root=render();
 (root.querySelector('[aria-label="Share Historical context"]') as HTMLButtonElement).click();await vi.waitFor(()=>expect(root.querySelector('textarea')).not.toBeNull());
 expect(root.querySelector('textarea')?.value).toContain('https://example.com/source');expect(document.activeElement).toBe(root.querySelector('textarea'));
});
