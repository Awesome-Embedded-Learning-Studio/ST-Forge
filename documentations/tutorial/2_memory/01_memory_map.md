---
title: 内存映射全景：4GB 摊开，连一个位都有自己的门牌
---

# 内存映射全景：4GB 摊开，连一个位都有自己的门牌

汇编那一篇收工的时候，预告已经写在纸上了：咱们的下一站是内存系统，4GB 的地址空间怎么划、位带是怎么回事、一条 store 到 GPIO 的完整旅程怎么走，手里的 ldr 和 str 到了那里要换一张大地图看。内存系统的开篇就办这件事，把地图摊开。摊开之前咱们还得清一笔欠着的数：C 语言的硬件侧面那一章留下过一问，GPIOC 为什么住在 0x40011000、隔壁 GPIOB 为什么是 0x40010C00，当时说好了大图不摊、留给内存映射摊开时手算核对。今天开讲的这一篇就是内存映射，这些地址咱们一个个算到底，算完了拿手册和模拟器两头对数。

咱们还得把一盆冷水泼在前头。这颗芯片的家底咱们早就清点过：64 KB Flash 加 20 KB SRAM，满打满算 84 KB 的实际存储，可它的地址地图却画到了 4GB。中间差了五万倍，地图跟家底是对不上的。对不上才是对的：地址从来就没承诺过自己是内存的尺寸，它其实是一套编号系统，32 根地址线能编出 2 的 32 次方个号，编号铺满了 4GB，至于实际接了多少存储、挂了多少外设，那就是另一回事了。本章要看的，就是这套编号是怎么分的，以及 ST 往编号里填了哪些真东西。

仪器和口径咱们照旧交代。模拟器用的还是 micro-forge，本章贴的每段输出都是真跑出来的，编译反汇编用的还是 arm-none-eabi 那一套。翻书的名册照旧带上，四本都在场：合同（ARMv7-M 架构手册）与它的教学消化版《Cortex-M3 权威指南》，是编程模型那一篇立下的头两层。讲施工的 TRM 是流水线那一篇添上的第三本。F103 具体往地图里填了什么，咱们查的是 ST 的 RM0008 参考手册，这本的分工是课程总览那一篇认下的。手边还有一份现成的对数材料，咱们别浪费。黄金模板带进来的 CMSIS 头文件 stm32f103xb.h，ST 把每个区的基地址都写成了宏，咱们算出来的每个数都拿它对一遍。笔者的工作目录是 /tmp/p21，咱们自己跑的话路径随意换，链接脚本还是那八行的 f103.ld。

## 一张 4GB 的地图：地址是门牌号，不是内存的尺寸

分区的事合同里写得明明白白。ARMv7-M 架构手册把 4GB 空间切成了几个大块，咱们把边界抄成一张表，口径全按手册的来：

| 区 | 地址范围 | 大小 | 是什么 |
| --- | --- | --- | --- |
| Code | 0x00000000 至 0x1FFFFFFF | 512MB | 代码区，指令从这里取 |
| SRAM | 0x20000000 至 0x3FFFFFFF | 512MB | 片上内存区 |
| Peripheral | 0x40000000 至 0x5FFFFFFF | 512MB | 片上外设区 |
| External RAM | 0x60000000 至 0x9FFFFFFF | 1GB | 外部内存区，两段 512MB 拼成 |
| External Device | 0xA0000000 至 0xDFFFFFFF | 1GB | 外部设备区，同样两段 |
| PPB | 0xE0000000 至 0xE00FFFFF | 1MB | 内核私有外设总线 |
| Vendor | 0xE0100000 至 0xFFFFFFFF | 511MB | 厂商自定义区 |

咱们看门牌号的规律：每往上一个区，高几位地址就跳了一档，咱们从 0x00000000、0x20000000、0x40000000 一路数下来，看到的就是地址线高位的台阶。分区并不是等分的，前三个区各占了 512MB，External 两兄弟各占了 1GB，到了 0xE0000000 却突然收窄成 1MB 的 PPB，剩下的一大段 511MB 留给了厂商。收窄的那一下是有讲究的：PPB 是内核自己的地盘，ARM 把 NVIC、SysTick、调试部件这些贴身的外设全安在了这 1MB 里，ST 在这里的发言权是零。

咱们其实早就进过 PPB 区了。编程模型那一篇配 SysTick 写过的 0xE000E010，汇编那一篇提过的 CCR 配置寄存器 0xE000ED14，全落在 0xE0000000 至 0xE00FFFFF 的 1MB 里。这些住的就是内核自家的外设，正式的住址在 PPB 区，ARM 把最贴身的外设留在了离自己最近的地方。

咱们看地图再往下，External RAM 和 External Device 这两块的名字里都带着 External，说的就是芯片外头。F1 家的芯片想接外部 SRAM 或者 LCD 的时候，靠的是 FSMC 这个外设，它把外面的存储器映射进 0x60000000 起的窗口。咱们这块 Blue Pill 上没接这些东西，External 两兄弟在地图上整块空着。FSMC 驱 LCD 这类重硬件的方向，咱们这门课不做它，认得门牌就够了。

地图上还有大片没画的地方。表里各区之间夹着的地址、每个区内部没被占用的段落，都是保留地，架构手册和 ST 的手册都没往里填过东西。保留地去不得，咱们拿模拟器真跑一次试试下场。下面这段咱们存成 ghost.s，去读 Code 区里一段没主的地址：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x10000000      /* reserved stretch inside the Code region */
    ldr  r1, [r0]             /* read from unmapped space */
    movs r2, #0x5A            /* reached only if the read somehow succeeded */
park:
    b    park
```

```console
$ /home/charliechen/micro-forge/build/micro-forge run ghost.elf \
    --max-steps 10 --snapshot-json ghost.json
[ERROR][fault] PC=0x0800000C opcode=0x6801 kind=DataAccessFault
[ERROR][fault] PC=0x225A6800 opcode=0x0000 kind=InstructionFetchFault detail=fetch
[micro-forge] state=Faulted stop=StepError
```

头一行就是正主：读 0x10000000 的 ldr，编码 6801 跟汇编那一篇的寻址表对得上号，执行到它当场报了 DataAccessFault，r2 的 0x5A 没等到。真芯片上这一读的归宿咱们手里没有真板记录，架构手册也把这层留给了实现去定，咱们不下断言，异常的取证寄存器，异常与中断那一章会发到咱们手上。第二行的 InstructionFetchFault 咱们得认下实情：进异常该干的事模拟器其实都干了，压栈、取向量的活一路都工作，乱地址那一跳出在咱们自己的向量表上——它只填了头两项，故障向量那一项是空的，取到的入口本来就没准头，真芯片上同样会这么跳。模拟器缺的是收尾的两样：跳空之后它没有进手册说的 lockup 状态（异常路上又出错的处理器停摆等救），从位带窗口取指的活它倒是照数据访问的路子翻译了，手册写的口径是指令访问不重映射。那扇窗开在哪、怎么算，位带一节咱们正面讲。缺的这两样，毛病都记在了模拟器的名下，芯片是不背的，咱们记进仪器册子。地图的道理本身很简单：门牌没登记过的地方，访问就成了事故。

## F103 在地图上的落位：三个大数手算到底，答案全在头文件里

大区划完了，咱们把 F103 真正住人的三处标出来。Flash 落在 Code 区的 0x08000000，SRAM 落在 SRAM 区的 0x20000000，外设全部挤在 Peripheral 区的 0x40000000 起。三个大数咱们不是头一回见了，黄金模板那一章的链接脚本里就写着头两个：

```ld
MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}
```

当时咱们照着数据手册核对过容量，现在地图摊开了，咱们能反过来问一句：链接脚本为什么把地址写得这么死？因为链接器只认地址：段要是摆进了 0x08000000，烧录工具干的活就是往 Flash 里写。段要是摆进了 0x20000000，启动代码干的活就是往 SRAM 里搬。地址要是写错了地方，程序就会被摆到芯片根本没有的存储上，跑起来就没了影。黄金模板那一章的原话咱们引来作证：“咱们要是把表里的一个数写错了，程序就会被摆到芯片根本没有的地方，跑起来就直接没影了。”现在咱们知道它背后的地图长什么样了。

三个大数还能从一份更权威的材料里对出来。CMSIS 头文件就躺在黄金模板的依赖里，咱们真跑一段 grep 把定义抠出来看：

```console
$ cd third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include
$ grep -n "#define FLASH_BASE\|#define SRAM_BASE\|#define PERIPH_BASE\|#define SRAM_BB_BASE\|#define PERIPH_BB_BASE" stm32f103xb.h
572:#define FLASH_BASE            0x08000000UL /*!< FLASH base address in the alias region */
574:#define SRAM_BASE             0x20000000UL /*!< SRAM base address in the alias region */
575:#define PERIPH_BASE           0x40000000UL /*!< Peripheral base address in the alias region */
577:#define SRAM_BB_BASE          0x22000000UL /*!< SRAM base address in the bit-band region */
578:#define PERIPH_BB_BASE        0x42000000UL /*!< Peripheral base address in the bit-band region */
```

ST 白纸黑字写下的数，跟链接脚本、跟咱们这几个月写过的每个地址，咱们一对，结果是严丝合缝。表里还有两个带 BB 字样的新面孔 0x22000000 和 0x42000000，它们是位带的别名区基地址，咱们到位带一节正面接待。

外设区里咱们接着算。C 语言的硬件侧面那一章的欠条，现在咱们兑付。GPIOC 为什么是 0x40011000，GPIOB 为什么是 0x40010C00，咱们挨个算。算法还是老一套的基地址加偏移，只是这次咱们从地图的顶上算起，一层一层地往下加。头一层是大区的门牌，外设区从 PERIPH_BASE 的 0x40000000 起。第二层是总线的门牌，F103 的外设分挂在三条总线上，头文件里的写法直白：

```console
$ grep -n "#define APB2PERIPH_BASE\|#define GPIOB_BASE\|#define GPIOC_BASE" stm32f103xb.h
583:#define APB2PERIPH_BASE       (PERIPH_BASE + 0x00010000UL)
603:#define GPIOB_BASE            (APB2PERIPH_BASE + 0x00000C00UL)
604:#define GPIOC_BASE            (APB2PERIPH_BASE + 0x00001000UL)
```

咱们把 GPIOC 的门牌完整算一遍。APB2 总线上的外设住在 0x40000000 加 0x10000 的地方，得到的就是 0x40010000。GPIO 的端口排排坐，C 口排在偏移 0x1000 的位置，咱们拿 0x40010000 加 0x1000，得的是 0x40011000。B 口排在偏移 0xC00 的地方，咱们拿 0x40010000 加 0xC00，得的就是 0x40010C00，两张欠条一起清了。再往下走一层就是寄存器了：C 语言的硬件侧面那一章用 offsetof 算过 BSRR 的偏移是 0x10，咱们拿 0x40011000 加 0x10 得出的数是 0x40011010，跟那一章打印出来的 &GPIOC->BSRR 一模一样。同一串算术咱们现在能从 4GB 地图的顶上一路算到某个寄存器的门牌，中间没有任何一步是靠背数的，全是指针的加法。

Code 区里还有两处值得标注的落位。一处是 0x1FFFF000 起的系统存储器，出厂烧死的串口引导程序住在里面，BOOT 跳线拨到 1 的时候芯片从它启动，那套烧录流程的详细走法，咱们到启动那一章再看。另一处就是开头的 0x00000000，咱们单独开一节说它。

## 0x00000000 是一扇窗：BOOT 引脚决定它对准谁

地图的起点 0x00000000 有点特殊。咱们在编程模型那一篇看过：上电后处理器从 0 地址读词装进 SP、从 4 地址读词装进 PC，可咱们明明把程序烧在 0x08000000，向量表的摆位也在 0x08000000，0 地址怎么会有咱们的栈顶和复位向量？

答案是这样的：0x00000000 是一扇窗，窗后接的是谁，BOOT 引脚说了算。BOOT0 拨成 0 的时候，窗后接的是主 Flash，0 地址起的那段地址就成了 Flash 起点的别名，读 0 地址就是读 0x08000000。BOOT0 拨成 1 的时候再看 BOOT1，接的是系统存储器或 SRAM。三种接法里 F103 日常用的都是头一种，课程总览那一篇交代过 BOOT0 平时留在 0 的原因。BOOT 的完整开关表、串口烧录的用法，咱们到启动那一章再碰，在这里咱们只认下一件事，0 地址是别名窗口，后头没有一块属于它自己的存储。

咱们不能空口说它是窗，拿模拟器看一眼窗后的实况。咱们用 dump-mem 加载固件后直接读内存，把 0 地址和 0x08000000 各读 16 个字节摆在一起：

```console
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x00000000 --len 16
00000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x08000000 --len 16
08000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
```

两份的内容一模一样，连一个字节的差都没有。头四个字节 00 50 00 20 按小端读回来的数是 0x20005000，那是栈顶的初值，后面四个 D5 01 00 08 读回来的是 0x080001d5，那是复位的向量，正是黄金模板那一章从 0x08000000 抠出来的头两个词。模拟器默认按 BOOT0 为 0 接的线，0 地址这扇窗对准了 Flash，咱们透过窗看到了向量表。处理器上电从 0 地址取向量，取到的其实是 0x08000000 的内容，编程模型那一篇只当它是硬件行为的两句话，现在咱们把地址层的原因也对上了。

## 位带：一个位放大成一个字的门牌

地图的骨架认完了，咱们办本章的正事：位带。它要解决的问题，咱们天天在碰。C 语言的硬件侧面那一章教的置位惯用法 `reg |= 1u << 13`，落到指令上是三步的活，汇编那一篇的 set_bit 例子看得清楚：ldr 的活是把旧值读回来，orr 的活是拼上该拼的位，str 的活是把新值写回去。三步有什么不好？两样。一样是多花了指令，咱们马上真编对照。另一样更麻烦：读和写中间要是有人插进来改了同一个寄存器，咱们读回来的旧值就会把人家的改动覆盖掉。C 语言的硬件侧面那一章提过 GPIO 家的解法 BSRR，这一章咱们看的是架构家的解法。

位带的思路一句话能说完：把位带区里每一个位，都在别名区里配一个自己的字地址。往那个字地址写数，硬件只看写值的第 0 位：这个位是 1 的时候把对应的位放上去，是 0 的时候放下来，写值的其余位一概不理。读那个字地址的时候，读回的是 0 或 1。咱们手里的 str 还是原来的 str，只是地址经过了换算。

位带的出身咱们顺带交代：它是 Cortex-M3 施工图纸上的特性，ARMv7-M 的合同里没有它的条款，讲它的书是 TRM、ST 的编程手册 PM0056 和权威指南。换算的公式，TRM 和 PM0056 写的是 bit_word_addr = bit_band_base + (offset*32) + (bit*4)，权威指南给的是同一件事的宏形式，三个量的含义咱们对齐口径：bit_band_base 取别名区的起点，SRAM 侧的起点是 0x22000000，外设侧的起点是 0x42000000，offset 是目标字节在位带区里的偏移，bit 是位的序号。位带区的地界并不是整个 SRAM 或整个外设区，TRM 和权威指南都只圈了每边开头的 1MB：SRAM 的 0x20000000 至 0x200FFFFF，外设的 0x40000000 至 0x400FFFFF。咱们算一算别名区为什么是 32MB：1MB 装着 2 的 20 次方个字节、每个字节 8 个位，共 2 的 23 次方个位，每个位配 4 字节的门牌，别名区就要 2 的 25 次方字节。SRAM 的别名区因此铺在 0x22000000 至 0x23FFFFFF，外设的别名区同理铺到 0x43FFFFFF。F103 的 20KB SRAM 和全部外设都落在了开头的 1MB 里，整块享受的是位带的待遇。

咱们把 GPIOC 的 ODR 第 13 位拿出来手算一遍，这个位管的就是 PC13 那盏板载灯。ODR 的门牌咱们现场补一步：偏移 0x0C 在 C 语言的硬件侧面那一章的寄存器表里列着，咱们拿 0x40011000 加 0x0C，得的就是 0x4001100C，它在位带区里的偏移是 0x1100C。咱们代入公式：0x42000000 加上 0x1100C 乘 32，0x1100C 乘 32 得的是 0x220180，再加上 13 乘 4 的 0x34，得的就是 0x422201B4。这个数咱们马上要三路对质，gcc 编出来的版本对一遍，模拟器里跑出来的对一遍，三路对上的话它就立住了。

咱们还是用最干净的 SRAM 位带把机制验清楚。下面这段咱们存成 bbsram.s，往 0x20000010 里摆的种子值是 0x12345678，然后咱们只通过别名地址动它的第 13 位，再从原地址读回来看动静。第 13 位的别名地址按公式算：0x22000000 加 0x10 乘 32 的 0x200，加 13 乘 4 的 0x34，得的是 0x22000234：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x20000010      /* scratch word in SRAM */
    ldr  r1, =0x12345678
    str  r1, [r0]             /* seed: [0x20000010] = 0x12345678 */
    ldr  r1, =0x22000234      /* alias of bit 13 of word 0x20000010 */
    movs r2, #1
    str  r2, [r1]             /* alias write 1: set bit 13 */
    ldr  r3, [r0]             /* r3 = 0x12347678? */
    movs r2, #0
    str  r2, [r1]             /* alias write 0: clear bit 13 */
    ldr  r4, [r0]             /* r4 = 0x12345678? */
    ldr  r1, =0x22000254      /* alias of bit 21 of word 0x20000010 */
    ldr  r5, [r1]             /* alias read: bit 21 of 0x12345678 = 1? */
park:
    b    park
```

编译链接的活照旧，咱们让它跑十五步停在 park，快照里咱们关心的三个寄存器是这么一副样子：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bbsram.o bbsram.s
$ arm-none-eabi-ld -T f103.ld -o bbsram.elf bbsram.o
$ /home/charliechen/micro-forge/build/micro-forge run bbsram.elf \
    --max-steps 15 --snapshot-json bbsram.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bbsram.json
$ jq '.cpu | {r3: .regs.r3, r4: .regs.r4, r5: .regs.r5}' bbsram.json
{
  "r3": "0x12347678",
  "r4": "0x12345678",
  "r5": "0x00000001"
}
```

咱们逐个对数。r3 读到的是 0x12347678，种子值里只有第 13 位被举了起来，0x5678 变成了 0x7678，其余的 31 个位原封没动。r4 读到的是 0x12345678，别名写零把位又放了下去，种子值完整归了位。r5 读到的是 1，位带读也用上了：第 21 位的别名地址 0x22000254 是咱们按公式另算的，0x12345678 的第 21 位确实是 1，读回来的就是裸的 1，不带别的位。写的载荷咱们再拿两个真跑的对照把规则认全。TRM、PM0056 和权威指南三处写的都是第 0 位定置清的规则：写值的第 0 位是 1 就置位，写值的第 0 位是 0 就清位，其余的位一概不看。头一个对照咱们把载荷换成 0x55，它的第 0 位是 1，读回来的还是 0x12347678，0x55 的其余位一个都没混进去，写值并不是原样地搬运。第二个对照换 0x0E：它是非零的数，第 0 位却是空的，按手册的规则这一写该把位放下来。咱们照 bbsram.s 的样子编一份 bb0e.s，别名写的载荷换成 0x0E，真跑的读数是：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bb0e.o bb0e.s
$ arm-none-eabi-ld -T f103.ld -o bb0e.elf bb0e.o
$ /home/charliechen/micro-forge/build/micro-forge run bb0e.elf \
    --max-steps 10 --snapshot-json bb0e.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bb0e.json
$ jq '.cpu | {r2: .regs.r2, r3: .regs.r3}' bb0e.json
{
  "r2": "0x0000000e",
  "r3": "0x12347678"
}
```

模拟器把位又举了起来，r3 还是 0x12347678：它做成的规则是非零就置位，第 0 位它是没有看的。两条规则在 0x55 身上是一致的，到了 0x0E 身上分了家。分家的另一半要真芯片才能裁决，咱们手里没有真板，只能等板子接上了来对，模拟器做的这一半咱们记进仪器册子。

位带的窗口两头都通了，咱们把它用到灯上。GPIOC 的 ODR 第 13 位的别名地址，手算的答案是 0x422201B4，咱们把下面这段存成 bbled.s，写的两次都是别名地址，写 1 的那回把 PC13 拉高，写 0 的那回拉低，然后从 ODR 的真地址读回来看：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x422201B4      /* alias of bit 13 of GPIOC ODR (0x4001100C) */
    ldr  r2, =0x4001100C      /* the real ODR address, to read back */
    movs r1, #1
    str  r1, [r0]             /* alias write 1: PC13 high, LED off */
    ldr  r3, [r2]             /* r3 = ODR now */
    movs r1, #0
    str  r1, [r0]             /* alias write 0: PC13 low, LED on */
    ldr  r4, [r2]             /* r4 = ODR now */
park:
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bbled.o bbled.s
$ arm-none-eabi-ld -T f103.ld -o bbled.elf bbled.o
$ /home/charliechen/micro-forge/build/micro-forge run bbled.elf \
    --max-steps 20 --snapshot-json bbled.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bbled.json
$ jq '.cpu | {r3: .regs.r3, r4: .regs.r4}' bbled.json
{
  "r3": "0x00002000",
  "r4": "0x00000000"
}
$ jq -c '.events[] | select(.dev == "GPIOC")' bbled.json
{"op":"R","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
{"op":"W","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"W","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
```

咱们把两样证据分开读。头一样是寄存器里的证据：写 1 之后 ODR 读回的是 0x00002000，正是第 13 位单独举起的样子，写 0 之后归了零。灯的接法是低电平点亮，所以这两下在真板上就是灭和亮，咱们在模拟器里看到的是 ODR 的值，快照的外设段里 GPIOC 的 odr 也记着 0x00000000，终态停在了点亮的那一下。

第二样证据就更妙了，落在 MMIO 的记录里。MMIO 是内存映射 IO 的缩写，说的就是咱们这一章干的事，把外设当成内存地址来读写。快照 JSON 的 events 段记的就是总线上每一笔这样的访问，地址、值和收货人都在。咱们写数的指令从头到尾只碰过别名地址 0x422201B4，程序里另有两笔对照的读落在了真地址上，加起来 GPIOC 设备看见了六次访问，地址全是真地址 0x4001100C。地址是谁换的？总线换的。咱们写别名，总线把 0x422201B4 翻译成了对 0x4001100C 的读改写，头两行的读零写 0x2000 就是一次别名写展开成的两步，读的是旧值、写的是新值，这两步在总线事务里是一体的，中断是插不进去的。课程总览那一篇埋过的那句话，往一个特殊地址写一位、硬件替咱们改到另一个地址上，说的就是它，今天咱们把两头的地址都亲眼看到了。

C 语言这一层咱们也真编一版，位带的宏写出来是这个样子，咱们存成 bitband.c：

```c
#include <stdint.h>

/* Cortex-M3 bit-band: alias window over the first 1MB of the
   peripheral region. bit_word_addr = 0x42000000
   + (byte_offset * 32) + (bit * 4). */
#define PERIPH_BASE     0x40000000UL
#define PERIPH_BB_BASE  0x42000000UL
#define BB_ADDR(reg, bit) \
    (*(volatile uint32_t *)(PERIPH_BB_BASE + \
        (((uint32_t)(reg) - PERIPH_BASE) * 32UL) + ((uint32_t)(bit) * 4UL)))

#define GPIOC_ODR  (PERIPH_BASE + 0x1100CUL)   /* 0x4001100C */

void led13_bb_set(void)   { BB_ADDR(GPIOC_ODR, 13) = 1u; }
void led13_bb_clear(void) { BB_ADDR(GPIOC_ODR, 13) = 0u; }

uint32_t led13_bb_read(void) { return BB_ADDR(GPIOC_ODR, 13); }

/* the read-modify-write way, for comparison */
void led13_rmw_set(void)
{
    *(volatile uint32_t *)GPIOC_ODR |= (1u << 13);
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c bitband.c -o bitband.o
$ arm-none-eabi-objdump -d bitband.o

bitband.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <led13_bb_set>:
   0:	2201      	movs	r2, #1
   2:	4b02      	ldr	r3, [pc, #8]	@ (c <led13_bb_set+0xc>)
   4:	f8c3 21b4 	str.w	r2, [r3, #436]	@ 0x1b4
   8:	4770      	bx	lr
   a:	bf00      	nop
   c:	42220000 	.word	0x42220000

00000010 <led13_bb_clear>:
  10:	2200      	movs	r2, #0
  12:	4b02      	ldr	r3, [pc, #8]	@ (1c <led13_bb_clear+0xc>)
  14:	f8c3 21b4 	str.w	r2, [r3, #436]	@ 0x1b4
  18:	4770      	bx	lr
  1a:	bf00      	nop
  1c:	42220000 	.word	0x42220000

00000020 <led13_bb_read>:
  20:	4b01      	ldr	r3, [pc, #4]	@ (28 <led13_bb_read+0x8>)
  22:	f8d3 01b4 	ldr.w	r0, [r3, #436]	@ 0x1b4
  26:	4770      	bx	lr
  28:	42220000 	.word	0x42220000

0000002c <led13_rmw_set>:
  2c:	4a02      	ldr	r2, [pc, #8]	@ (38 <led13_rmw_set+0xc>)
  2e:	68d3      	ldr	r3, [r2, #12]
  30:	f443 5300 	orr.w	r3, r3, #8192	@ 0x2000
  34:	60d3      	str	r3, [r2, #12]
  36:	4770      	bx	lr
  38:	40011000 	.word	0x40011000
```

咱们头一步对地址。led13_bb_set 的字面量池装着 0x42220000，str.w 的偏移是 436，也就是十六进制的 0x1B4，两头的数一加，得到的就是 0x422201B4。编译器算出来的、咱们手算的、模拟器里真跑的，三个 0x422201B4 对上了榫，手算的路走通了。再看指令的开销。位带版的写就是一条 str.w，读靠的就是一条 ldr.w，装常数用的 ldr 和 movs 是给地址和载荷打前站的。读改写版则三步全须全尾地上了：读回 ODR、orr 拼位、写回去。三路对质把位带一节开头说好的真编对照收了口：位带版写数的活归一条指令，对照读改写版的三条，判定也就落定了。

位带的手艺咱们收进工具箱，三条边界咱们也顺手记下。一条在硬件：别名地址也要求 4 字节对齐，汇编那一篇记过了一句，真芯片上错了对齐的下场，手册给的口径是结果不可预测，保证当场报 UsageFault 的路只有一条，就是把汇编那一篇认过的 UNALIGN_TRP 开关打开，模拟器在这一点上倒是没有罚。一条在写值的判读：手册三处写的都是第 0 位定置清，模拟器做成了非零置位，0x0E 的对照实验咱们在前面真跑过了。一条在时钟：位带写落到的终究是外设寄存器，外设的时钟要是没开，写进去的就算白写，这话黄金模板那一章倒是提过。咱们刚跑的 bbled.elf 其实没开 GPIOC 的时钟，ODR 却照样变了，这是模拟器的宽松，真芯片上的这笔要照付。时钟门控的完整来龙去脉，咱们到总线矩阵那一篇正面算。

## GDB 改内存点灯：一行外设代码不用写

地图认完、位带验完，咱们做一个把整章串起来的练习：不写一行外设代码，把灯给点亮了。思路是把内存映射的道理推到底。既然外设就是地址、写地址就是拧硬件，写地址的手就不必是 CPU，调试器其实也行。GDB 连上活的芯片，咱们拿 set 命令往 0x40011010 写个数，灯就该亮了。C 语言的硬件侧面那一章算过 &GPIOC->BSRR 是 0x40011010，那一章说的是电脑上只能算不能写，今天咱们把写的一半补上。

模拟器这一层咱们能给出链条的前半段：程序写 ODR，灯的状态跟着变。咱们拿黄金模板的固件跑第一轮，跑五十万步拍快照看 GPIOC 的 odr，读回来的是 0x00002000，PC13 的电平高着，灯灭的状态没变过。咱们别急着怀疑谁，把步数的口径想一遍：流水线那一篇验过，模拟器的 cycles 数的其实是指令条数，一条指令记的是一拍。呼吸灯的 HAL_Delay(1000) 等的是一千次 SysTick，一次 tick 折的是 64000 个周期，一秒钟的等待折成指令是六千四百万条，五十万步折下来才八毫秒的工夫，离灯的翻转还早着呢。咱们把步数加够，三档的快照连着拍：

```console
$ for n in 500000 66000000 130000000
  do
    /home/charliechen/micro-forge/build/micro-forge run \
        /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
        --max-steps $n --snapshot-json gt3_$n.json 2>/dev/null
    jq -r --argjson n $n \
        '[$n, (.peripherals.gpio[] | select(.port=="C") | .odr),
            .run.cycles] | @tsv' gt3_$n.json
  done
500000	0x00002000	500000
66000000	0x00000000	66000000
130000000	0x00002000	130000000
```

咱们把三档连起来读：五十万步灭、六千六百万步亮、1.3 亿步又灭，跟呼吸灯一秒一翻的节奏正好对上。0x00002000 说的是 PC13 输出高电平、灯灭，主循环开头那次 WritePin 拉灭的，六千六百万步约合一点零三秒的时长，刚翻成了低电平点亮，再过一秒又翻了回去。弯路也值得记一笔：咱们头一回拿五十万步去找一秒钟的翻转，差了两个数量级，咱们取证之前把口径换算清楚，比跑完了再猜省事得多。

链条的前半段在模拟器里走通了：写 ODR 的 0x2000 与否，对应着灯的灭与亮，咱们全程没碰任何外设函数，动到的只有地址。后半段得把写地址的手换成 GDB，模拟器这边咱们交不了差：run 子命令的参数表里没有暂停注入的口子，快照的导出也只是读，dump-mem 只反映加载后的静态内存。咱们把这一段的验证层如实标给真板和 GDB 会话，走法咱们写清楚。

板子按环境篇调试一篇的办法接好 ST-Link，黄金模板的固件烧进去，VS Code 里 F5 起了会话，程序停在 main 的入口。然后咱们在调试控制台里敲的，就是两行命令的事：

```text
(gdb) set {unsigned int}0x40011010 = 0x20000000
(gdb) set {unsigned int}0x40011010 = 0x00002000
```

写法的门道咱们认一下：花括号里是类型，咱们在告诉 GDB 按一个无符号 32 位数往那个地址写，等号右边就是要写的值。0x40011010 是 BSRR 的门牌，咱们手算过。头一条写的 0x20000000 是 1 左移 29 位，落在 BSRR 的高 16 位，高 16 位的活是把对应引脚清零，PC13 归了零，灯就亮了。第二条写的是 0x00002000，落在了低 16 位，低 16 位的活是把引脚置一，PC13 抬了起来，灯就灭了。两个值咱们都不是头一回见了，C 语言的硬件侧面那一章手写的 led_on 用的就是头一个数，黄金模板那一章反汇编过的 HAL_GPIO_WritePin，走的也是同一个寄存器。预期的现象咱们写明白：命令敲下去的当下，PC13 的灯立刻变，程序停着不动的期间，灯就停在咱们写的状态上。想看程序和咱们抢方向盘的样子，咱们把会话的 continue 放开，主循环每秒的 TogglePin 会把灯翻回去，那就是另一场好戏了。

有一处提前说清楚：这个练习吃的是黄金模板已经配好的底子。GPIOC 的时钟在 main 里开过，PC13 也配成了推挽输出，所以咱们两条 set 命令下去就见效。要是换一个空白的固件，时钟和引脚配置都得咱们用 GDB 一条条补，那反而把练习变成抄配置了。时钟为什么是写寄存器的前置条件，咱们到总线矩阵那一篇正面回答。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 4GB 分成哪几个大区？Code、SRAM、Peripheral 三区的起点各是什么数？PPB 区住着谁家的外设？
- F103 的 Flash、SRAM、GPIOC 各住在哪个门牌？从 4GB 地图的顶上到 BSRR 的门牌，中间是哪几步加法？
- 0x00000000 是什么？它和 0x08000000 是什么关系，由谁决定？
- 位带的公式长什么样？GPIOC ODR 第 13 位的别名地址，在纸上算得出 0x422201B4 吗？
- 位带写和读改写，编出来的指令差在哪几条？别名写在总线上展开成了什么？
- 保留区读一下会怎样？GDB 点灯写的是哪个地址、两个值各是点亮还是熄灭？

然后咱们动三次手。头一件：把 bbsram.s 里的第 13 位换成第 31 位，在纸上重算别名地址，改完了重跑，r3 里该出现的是 0x92345678。第二件：用位带别名去点 GPIOA 的 0 号脚。头文件里的 GPIOA_BASE 是 0x40010800，ODR 的偏移咱们在 C 语言的硬件侧面那一章认过是 0x0C，门牌咱们自己加出来，别名地址也按公式自己算，写 1 之后拿快照的 gpio 段对 A 口的 odr。第三件要干的就是 GDB 点灯，板子和 ST-Link 接得上的朋友走一遍正文的两条 set 命令，把灯的亮灭各看一次。哪一问答不上来的话，咱们就翻回上面相应的段落再读一遍，问题按小节的顺序排下来，位带一节的份量最重，占了两问，最后一问的两半分在两节里。

::: tip 三层验证
- 🖥 电脑：咱们在开发电脑上真编了位带的 C 代码，一条 str.w 的判定和读改写的三步对照，贴的是真输出，CMSIS 头文件的对数也在电脑上真跑。
- 🔬 模拟器：本章主验证层。SRAM 位带的置位清零读回、外设位带点灯、MMIO 记录里别名地址的翻译、0 地址别名窗的两份相同转储、保留区的故障、呼吸灯三档快照，咱们全在 micro-forge 里真跑，快照即证据。GDB 运行中改内存这一项模拟器没有暂停注入的口子，咱们如实标给真板层，正文给了走法与预期。
- 🔌 真板：两条 set 命令点灯灭灯，位带写规则分家的另一半（写 0x0E 到底置不置位）也得板子来裁决，等咱们把 ST-Link 接上亲手敲。
:::

---

内存系统的第一篇到这就收工了。咱们把 4GB 的地图一个区段一个区段认了过去，C 语言的硬件侧面那一章欠下的地址连本带利还清了，位带的 0x422201B4 过了手算、工具链、模拟器三道关，0x00000000 的那扇窗咱们也在模拟器里亲眼看过。地图摊开了，可地图上还压着一个大问号：地址是编号，编号怎么走到真东西上？GPIOC 挂在哪条总线、时钟的门谁在守、一条 store 从内核出发到 GPIOC 的门牌要走几道桥，这些都是总线矩阵与挂载结构的正题，汇编那一篇预告过的 store 完整旅程，咱们在内存系统的下一篇里逐站走完。咱们下一章见。
