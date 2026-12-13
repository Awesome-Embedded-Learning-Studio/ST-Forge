---
title: 断点的硬件实现
description: 断点靠 FPB 的取指比较器在取指路上比地址，匹配了就把半条指令换成 BKPT，这一页讲谁在比、比什么，Flash 里的断点为什么只有六个，RAM 里的断点为什么不一样。
chapter: 7
order: 2
tags:
  - toolchain
  - debug
difficulty: intermediate
---

# 断点的硬件实现

[上一页](./01-halt-and-registers)咱们把停机的通道走完了，可上一页讲的停机，有个前提：得有人替您按暂停。您调试的时候多半不肯一直守着暂停键，您想要的是处理器跑到某一行自己停下，那这个活就归断点管了。序章黄金模板一章的[第一次 GDB 那一页](../../00-foundations/05-golden-template/08-first-gdb)带您下过断点，GDB 回了您一行 `Breakpoint 1 at 0x80001d4`，这一页咱们把那行字背后的机制翻出来：处理器每一秒取几千万条指令，是谁在替您比对这些地址？比中了之后，处理器怎么知道自己该停？还有一件咱们要用数字说清的事：Flash 里的断点为什么个数有限，RAM 里的断点为什么又不受这个数管。

## 谁在比：FPB 和它的八个比较器

比对地址的活，交给一个专门的小单元来干，它的大名叫 Flash Patch and Breakpoint unit，咱们下面简称 FPB（一个做两件事的单元：给取指下硬件断点，再把代码空间的访问改道去别处）<RefLink id="1" preview="ARM DDI 0337E, 11.4 FPB" />。它的寄存器从 0xE0002000 排起，咱们把用得着的几个列在下面<RefLink id="2" preview="ARM DDI 0337E, Table 11-1 FPB register summary" />：

| 地址 | 名字 | 它管什么 |
| --- | --- | --- |
| 0xE0002000 | FP_CTRL | 总开关，外加比较器个数的回读 |
| 0xE0002004 | FP_REMAP | 改道用的目标地址（补丁那一半功能用的） |
| 0xE0002008 到 0xE0002024 | FP_COMP0 到 FP_COMP7 | 八个比较器，一人一个比较地址 |

八个比较器到咱们手里，能下断点的只有其中六个。手册把它们分成了两种。其中两个配的是文字比较器（literal comparators），比对的是从代码空间加载字面量的访问，剩下六个配的是指令比较器（instruction comparators），比对的是从代码空间来的取指，咱们下断点用的正是指令比较器的六个名额。手册还给它们留了一条专属的路：指令比较器匹配的时候可以不改道，而改把一条断点指令回给处理器核，硬件断点就是这么做的<RefLink id="1" />。

咱们不只信散文，寄存器自己会报数给咱们看。FP_CTRL 里有三个只读的字段，NUM_CODE1 存的是 b0110，也就是六个指令比较器的意思，NUM_LIT 存的是 b0010，也就是两个文字比较器的意思，NUM_CODE2 存的是 b000，说明一整行十六个的比较器一组都没凑上<RefLink id="3" preview="ARM DDI 0337E, Table 11-2 Flash Patch Control Register bit assignments" />。咱们这颗 r1p1 的核出厂就带了六个能下断点的名额，数目是硅片里的电路定下的，咱们到[下一页](./03-watchpoints)讲数据观察点的时候，还会跟这类定死的数目打一回照面。

```mermaid
flowchart LR
    A["处理器取指<br/>地址落在代码空间"] --> B{"FPB<br/>八个比较器同时在比"}
    B -->|"不匹配"| C["照常执行原指令"]
    B -->|"指令比较器匹配<br/>REPLACE 配成 BKPT"| D["FPB 把断点指令 BKPT<br/>回给处理器核"]
    D --> E["处理器执行 BKPT<br/>产生调试事件"]
    E --> F["进了 Debug state<br/>S_HALT 置 1"]
```

## 比什么：取指路上的地址

FPB 比的是取指的地址，咱们拿每个 FP_COMPn 的位域来看，[28:2] 存的是 COMP 比较地址，也就是您要比的那个地址，最低两位是不参与比较的。ENABLE 占的是位 0，是每个比较器自己的开关，FP_CTRL 的总开关也得一起打开，两把开关都打开了比较才会生效<RefLink id="4" preview="ARM DDI 0337E, Table 11-5 Flash Patch Comparator Registers bit assignments" />。真正有点意思的是 [31:30] 的 REPLACE 字段，它决定匹配了之后干什么：b00 的意思是改道去补丁地址，b01 的意思是给低半字下 BKPT，b10 的意思是给高半字下，b11 的意思是两个半字都下<RefLink id="4" />。您下断点的时候，调试器替您填的就是后三种之一。

比对发生在什么时机，手册的交代很明白，咱们转述给您：比较是取指路上顺手做的，可比较的结果出来得太晚，而拦不住原来那趟取指。硬件的处理办法是让原指令照样取回来，然后处理器把这趟的结果扔掉，只用 FPB 回给它的字节<RefLink id="1" />。所以从处理器的视角看，它每次都执行了断点位置上的指令，只不过拿到的字节是 FPB 换过的 BKPT。

## BKPT：被换进去的那条指令

处理器最后拿到的 BKPT 是一条有正式条目的指令，它的 Thumb 编码是 0xBE 开头的一个半字。它的操作数 imm8 跟着指令存在半字里，手册写明了硬件不看这个数，留给调试器存自己的标记<RefLink id="5" preview="ARM DDI 0403E.e, A7.7.17 BKPT" />。您在调试器里看反汇编，断点位置上有时候就直接显示了 `bkpt 0x..`，后面那个数就是调试器写的记号。

BKPT 执行了之后去哪儿，要看调试的配置，手册把三条路都列给咱们了<RefLink id="6" preview="ARM DDI 0403E.e, C1.3 debug event 行为（Halting debug、DebugMonitor、HardFault 三条路的分岔）" />。咱们上一页认过的 DHCSR 总开关 C_DEBUGEN 是 1 的时候，调试事件就把处理器带进了 Debug state，也就是咱们按暂停之后的那个状态，S_HALT 置 1 了以后，寄存器就随便咱们搬了。C_DEBUGEN 是 0 但 DEMCR.MON_EN 是 1 的时候，BKPT 就不再停机了，而改触发一个 DebugMonitor 异常，板上跑的监控程序自己接手。两条路都关着的话，事件就升级成 HardFault 了，程序直接崩给您看。咱们这一章走的是第一条路，所以接上调试器、使能了停机调试，断点才有停的地方。

停稳之后您在 GDB 里敲 `info registers`，这次停的原因记在 DFSR 里，DFSR 的全名是 Debug Fault Status Register，翻译过来是调试故障状态寄存器的意思。它的 BKPT 位是 1 就说明这次停来自 BKPT 指令的执行或者 FPB 的匹配，调试器读它来判断停机的来由<RefLink id="7" preview="ARM DDI 0403E.e, C1.6 DFSR 的 BKPT 位" />。

## Flash 里的断点为什么只有六个

开头的问题，现在咱们用数字回答。片上 Flash（咱们烧固件的 64 KB 存储区）是只读性质的存储，芯片跑着的时候程序没法改自己的代码，咱们也没法让调试器往 Flash 里临时写一条 BKPT。留给它的只剩 FPB，而 FPB 的指令比较器一共六个，一个比较器只存一个比较用的地址。COMP 字段的低两位不参与比较，所以一个比较器最小能认出 4 个字节的窗口（两个半字的宽度，REPLACE 填 b11 的时候都下 BKPT）。咱们写了个小程序，把这个覆盖率算给您看：

```bash
cat > .dsh/rewrite/scratch/02-breakpoints/fpb_coverage.py <<'EOF'
# FPB 指令比较器能覆盖的地址范围：一个比较器只存一个比较地址
# FP_COMP 的 COMP 字段占 [28:2]，低两位 [1:0] 不参与比较，
# 所以一个比较器最小能认出 4 字节窗口（两个半字，REPLACE=b11 时都下 BKPT）。
FLASH_BASE = 0x08000000
FLASH_SIZE = 64 * 1024          # STM32F103C8T6 的片上 Flash，64 KB
N_CODE     = 6                  # FPB 指令比较器个数（TRM Table 11-2：NUM_CODE1 = b0110）

window      = 4                                        # 一个比较器认出的窗口，字节
cover_bytes = N_CODE * window                          # 6 个比较器同时启用能盖住的字节数
ratio       = cover_bytes / FLASH_SIZE * 100
need_full   = FLASH_SIZE // window                     # 想盖满整个 Flash 需要的比较器个数

print(f"一个指令比较器认出的窗口: {window} 字节")
print(f"{N_CODE} 个比较器同时启用能盖住: {cover_bytes} 字节 (0x{cover_bytes:X})")
print(f"片上 Flash 共 {FLASH_SIZE} 字节 (0x{FLASH_SIZE:X})，从 0x{FLASH_BASE:08X} 起")
print(f"覆盖率: {ratio:.4f}%")
print(f"想给整个 Flash 每个位置都备一个断点，需要 {need_full} 个比较器，实际有 {N_CODE} 个")
EOF
python3 .dsh/rewrite/scratch/02-breakpoints/fpb_coverage.py
```

```output
一个指令比较器认出的窗口: 4 字节
6 个比较器同时启用能盖住: 24 字节 (0x18)
片上 Flash 共 65536 字节 (0x10000)，从 0x08000000 起
覆盖率: 0.0366%
想给整个 Flash 每个位置都备一个断点，需要 16384 个比较器，实际有 6 个
```

咱们算出来的结果是，六个比较器全开了也只能盖住 24 个字节，只占整个 Flash 的 0.0366%。您要是一口气下七个断点，第七个就没地方放了。咱们没查到出处说调试器会怎么补救，多半是直接报错说硬件断点用完了，会不会帮您改走软件断点，得等板上的实验来答。

咱们再从固件这一头核一遍。固件里要是本来就编进了 BKPT 指令，程序跑到那儿的时候不用比较器也停。黄金模板里有没有现成的 BKPT？咱们拿 objdump（GNU 工具链里的反汇编器）把整个固件过了一遍：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d > .dsh/rewrite/scratch/02-breakpoints/firmware.txt
grep -c -i bkpt .dsh/rewrite/scratch/02-breakpoints/firmware.txt
```

```output
0
```

咱们数出来零处 BKPT，反汇编一共出了 1088 行。黄金模板里没有现成的断点指令，所以您下在 Flash 里的每个断点，都得消耗一个比较器的名额，六个名额用完就没了。

## RAM 里的断点为什么不一样

RAM（0x20000000 起的 20 KB SRAM）换了一副脾气，它随时是可写的。处理器跑着的时候，调试器顺着上一页讲的 AHB-AP 通道就能改 RAM 里的内容，所以 GDB 压根不用比较器。它直接把断点地址上的指令换成 BKPT，程序跑到那儿就停了。GDB 手册对自己的做法交代得很直白：它平常的做法就是用一条特殊指令，替换掉断点地址上的程序代码，程序停了之后，它再把原来的指令恢复回去<RefLink id="8" preview="GDB 手册，Breakpoints 一节：GDB normally implements breakpoints by replacing the program code" />。原指令能存能还的，这样的断点下多少个都不占硅片名额，上限只看调试器自己的设置，咱们管它叫软件断点。

Flash 上咱们没法使这一招，因为 Flash 写一次要走解锁、擦除、编程的一整套流程，而且按页算，调试器不可能为了您的一个断点把芯片重烧一遍。GDB 手册给硬件断点 `hbreak` 命令写的用途正好对上这件事实：它主要就是给 ROM 里的代码调试用的，好处是不用改动原指令的任何字节<RefLink id="8" />。所以两类断点的分工是存储介质决定的。地址落在 Flash 里的时候，GDB 就按存储映射自动帮您选了硬件断点，消耗的是 FPB 的比较器，名额的上限是六个。地址落在 RAM 里的时候，默认走的就是软件断点，改内存就行了，不占硅片的名额<RefLink id="8" />。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，把 ST-Link 接好、按环境篇调试篇的办法起一个 GDB 会话）。
要观察什么：咱们在 Flash 的函数里用 `hbreak` 下一个硬件断点，接着又用 `break` 下了一个，看 GDB 报出来的断点类型（swbreak 还是 hwbreak）。
预期现象：咱们应当看到 `break` 下在 Flash 上的那个被 GDB 自动转成了硬件断点（存储映射是只读的），而 `hbreak` 报的倒是 hwbreak。软件断点要等哪天咱们把代码放进 RAM 里跑了，用 `break` 才看得见 swbreak 的报法，黄金模板的代码全都待在 Flash 里，咱们眼下没这个机会。
手册依据：ARM DDI 0337E 的 11.4 节（六个指令比较器），ARM DDI 0403E.e 的 A7.7.17（BKPT 与调试事件），GDB 手册 Breakpoints 一节（软件断点靠的是替换指令，hbreak 靠的是硬件支持）。
记录：待填的模板，笔者还没在开发板上把两种断点各下一次，GDB 报的类型咱们一笔都没有。
:::

断点管的是程序跑到了哪一行，调试的另一半问题在数据上：某个变量被谁改了、被读了几次。数据上的停点不在取指路上，就得靠另一个单元在数据总线上比地址了，[下一页](./03-watchpoints)咱们去看 DWT。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="11.4 FPB"
    quotes="The FPB unit contains: Two literal comparators ... Six instruction comparators for matching against instruction fetches from Code space ... you can individually configure the comparators to return a Breakpoint Instruction (BKPT) to the processor core on a match || The comparison happens on the fly, but the result of the comparison occurs too late to stop the original instruction fetch"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="11.4.1, Table 11-1 FPB register summary"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="11.4.1, Table 11-2 Flash Patch Control Register bit assignments"
    quotes="NUM_LIT ... contains b0010 to indicate that there are two literal slots || NUM_CODE1 ... contains b0110 to indicate that there are six code slots"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="11.4.1, Table 11-5 Flash Patch Comparator Registers bit assignments"
    quotes="[31:30] REPLACE ... b01 = set BKPT on lower halfword, upper is unaffected || [28:2] COMP Comparison address"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="A7.7.17 BKPT"
    quotes="imm8 ... is ignored by the Arm hardware, but can be used by a debugger to store additional information about the breakpoint"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.3 Debug event behavior"
    quotes="A BKPT instruction is executed while Halting debug is disabled and the DebugMonitor is disabled ... escalates to a HardFault"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.6 DFSR"
    quotes="BKPT, bit[1] Indicates a debug event generated by BKPT instruction execution or a breakpoint match in the FPB"
  />
  <ReferenceItem
    id="8"
    author="Free Software Foundation"
    title="Debugging with GDB"
    publisher="FSF"
    chapter="Breakpoints"
    quotes="GDB normally implements breakpoints by replacing the program code at the breakpoint address with a special instruction || hbreak ... The main purpose of this is EPROM/ROM code debugging"
  />
</ReferenceCard>
