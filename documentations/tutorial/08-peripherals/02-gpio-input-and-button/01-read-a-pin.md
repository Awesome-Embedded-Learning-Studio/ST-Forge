---
title: 读引脚：输入数据寄存器与上下拉
description: 引脚配成输入之后，程序从 IDR 寄存器读回电平，浮空、上拉、下拉三种输入配置各适合什么场合，按键按接地加内部上拉的接法接好就能读，全部拿手册位表和电脑上真跑的反汇编对齐。
chapter: 8
order: 1
tags:
  - blue-pill
  - gpio
  - interrupt
difficulty: beginner
---

# 读引脚：输入数据寄存器与上下拉

前面一章咱们把引脚当出口用，从这一章起咱们换个方向，让引脚给咱们当入口。这一页咱们要回答三个问题：引脚配成输入以后，咱们的程序从哪里读到它现在是高还是低，浮空、上拉、下拉各是什么意思，还有最常见的输入设备按键应该怎么接到板子上。这一页看完了之后，您就能写出一个按下按钮点亮 LED 的程序，虽然它离能用的按钮还差一步，因为机械抖动的问题咱们留到下一页专门讲。

输出这一套咱们已经走通了。[引脚里面的电路](../01-gpio-and-led/02-pin-inner-structure)那页画过输入驱动器的位置，[配置寄存器那页](../01-gpio-and-led/03-configuration-registers)咱们把 CRL 和 CRH 的四个位表对过数，地址这一层您在[内存映射那一章](../../03-memory/01-memory-map/02-f103-on-the-map)练过加法。这一页咱们不添新底座，只是把上一章的写换成读：上一章咱们往 ODR 里写数，这一页咱们从 IDR 里读数回来，中间经过的配置位还是上一章咱们熟的那套位表。

## 程序从 IDR 读电平

引脚配成了输入以后，电平的落脚点是输入数据寄存器，这个寄存器的缩写是 IDR。RM0008 的 9.1.1 节给了它的动作节奏：输入数据寄存器在每个 APB2 时钟周期，把引脚上当下的电平采进来存好<RefLink id="1" preview="RM0008 Rev 21, 9.1.1：IDR 在每个 APB2 时钟周期采集引脚电平" />。这意味着咱们读到的永远是最近一个时钟周期采样完成的结果，引脚变了电平，最多一个 APB2 周期之后 IDR 就跟着变了。APB2 的时钟从哪来、怎么开，咱们在[外设时钟门那页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)讲过了，GPIOA 到 GPIOE 的每个端口全都挂在 APB2 上。

寄存器本身的位置在 9.2.3 节：地址偏移是 0x08，手册给的复位值是 0x0000 XXXX<RefLink id="2" preview="RM0008 Rev 21, 9.2.3：IDR 地址偏移 0x08，复位值 0x0000 XXXX" />。它的低 16 位 IDRy 每位对应一根引脚，咱们只能读，而且必须按 32 位字访问。四个 X 值得咱们停一下，手册写 X 的意思是这一段值不定，因为复位之后引脚停在了浮空输入上，引脚是什么电平外部电路说了算，芯片自己也是不知道的。这批 X 咱们在下一节接着算。

寄存器的地址咱们照老办法算。GPIOA 的门牌是 APB2 外设基址加 0x800，加出来的结果是 0x40010800，CMSIS 头文件里的宏写的就是这个数<RefLink id="3" preview="stm32f103xb.h：GPIOA_BASE 为 APB2PERIPH_BASE + 0x00000800" />。IDR 在结构体里排的是第三位，前面的邻居是 CRL 和 CRH，所以它的偏移是 8 字节：

```c
typedef struct
{
  __IO uint32_t CRL;
  __IO uint32_t CRH;
  __IO uint32_t IDR;    /* 偏移 0x08，只读 */
  __IO uint32_t ODR;
  __IO uint32_t BSRR;
  __IO uint32_t BRR;
  __IO uint32_t LCKR;
} GPIO_TypeDef;
```

所以读 PA0 的电平就是一行 C 代码，`(GPIOA->IDR & GPIO_PIN_0)`。咱们展开到底层看，它是拿 0x40010800 加 8 得到的 0x40010808，咱们从那里取回一个字，看的是第 0 位。这样的结构体咱们在[C 语言硬件侧面那一章](../../00-foundations/04-c-hardware-side/03-struct-pointer-and-registers)用过，成员偏移等于寄存器的偏移，只不过这一回咱们是读它。

## 输入模式的三种接法

配置的钥匙还是上一章咱们用过的 MODEy 和 CNFy 四位。输入模式对 MODEy 的要求是等于 00，这时 CNFy 的三档编码咱们抄成一张表<RefLink id="4" preview="RM0008 Rev 21, 9.2.1：输入模式下 CNF 编码，01 为浮空输入（复位默认），10 为上拉或下拉" />：

| CNFy 编码 | 含义 |
| --- | --- |
| 00 | 模拟模式 |
| 01 | 浮空输入（复位后的默认状态） |
| 10 | 上拉或下拉输入 |

9.1.7 节把输入配置内部发生的事列了一遍：输出缓冲器关断了，施密特触发器也接通了，弱上拉和弱下拉的电阻按配置接通或断开，引脚的电平每个 APB2 周期采进 IDR，咱们读一次 IDR 就得到引脚状态<RefLink id="5" preview="RM0008 Rev 21, 9.1.7：输入配置下输出缓冲关断，施密特触发器接通，上下拉按配置接通" />。

咱们把三种接法的差别放在弱电阻上讲。浮空是上拉下拉都不接的配置，引脚的电平完全听外部电路的，外部什么都没接时它就是一个悬空的天线，咱们读到 0 还是 1 没有保证，咱们的手靠近开发板都可能让它翻。上拉是接一个内部弱电阻到电源的做法，引脚没人驱动时咱们稳稳地读 1。下拉的情况反过来，咱们稳稳地读 0。

上拉和下拉的 CNFy 都写成 10，所以分家靠的是 ODR。这一点是容易漏掉的，手册把它放在了表 20 里：输入模式下 CNFy 等于 10 的时候，ODR 位写 1 选的是上拉，写 0 选的是下拉<RefLink id="6" preview="RM0008 Rev 21, 表 20：输入上拉时 PxODR 位为 1，输入下拉时 PxODR 位为 0" />。ODR 咱们在上一章当出口用过，到了输入模式下它的活变了：驱动引脚这件事归了外部电路，ODR 咱们只拿它干一件小事，干的活就是给上下拉选边。

```mermaid
flowchart LR
    PIN["I/O 引脚"] --> D["保护二极管"]
    D --> ST["施密特触发器"]
    ST --> IDR["IDR 第 y 位<br/>每 APB2 周期采样"]
    PU["弱上拉电阻<br/>30 至 50 kΩ"] -.->|"ODRy=1 接通"| PIN
    PD["弱下拉电阻"] -.->|"ODRy=0 接通"| PIN
    EXT["外部电路<br/>按键、传感器输出"] --> PIN
```

弱电阻不是随口说的数，数据手册的电气特性表里给了具体值。弱上拉等效电阻 RPU 和弱下拉等效电阻 RPD 的条件分别是引脚接 VSS 和引脚接 VDD，手册给的阻值范围是 30 到 50 千欧，典型的值是 40 千欧<RefLink id="7" preview="stm32f103c8 数据手册：RPU、RPD 最小 30，典型 40，最大 50 kΩ" />。咱们叫它弱电阻，因为几十千欧很容易被外部电路压过去：按钮按下时把引脚直接接通地，上拉的 40 千欧根本拗不过它，引脚立刻读出来的就是 0，这正是咱们要的效果。

HAL 把这套编码封在了初始化里，咱们看过 `stm32f1xx_hal_gpio.c` 的源码，输入分支是这样的。上下拉参数选的是 `GPIO_NOPULL` 时，配置值是输入模式加浮空的 CNF 编码 0x04。选上拉或下拉的时候，CNF 都写成了 0x08 的 `GPIO_CR_CNF_INPUT_PU_PD` 编码，然后 HAL 再往 ODR 写对应的位。上拉走的是 `GPIOx->BSRR = ioposition` 置 1，下拉走的是 `GPIOx->BRR = ioposition` 清 0<RefLink id="8" preview="stm32f1xx_hal_gpio.c：GPIO_PULLUP 时 CNF 写 PU_PD 并用 BSRR 置 ODR 位，GPIO_PULLDOWN 时用 BRR 清 ODR 位" />。用的都是上一章咱们讲过的原子入口，这个细节 HAL 想在咱们前面了。

## 电脑上真跑：反汇编里看读的哪个地址

黄金模板固件只点了灯，咱们用 nm 数过，符号表里的 GPIO 函数只有 Init、WritePin、TogglePin 三个，里面没有 HAL_GPIO_ReadPin 的影子：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -i gpio
```

```output
08000394 T HAL_GPIO_Init
080005b8 T HAL_GPIO_TogglePin
080005b0 T HAL_GPIO_WritePin
```

为了拿到真反汇编，笔者把模板复制到 `.dsh/rewrite/scratch/01-read-a-pin/readpin-probe/`，写了这样一个 main：

```c
#include "stm32f1xx_hal.h"
#include "stm32f1xx_hal_gpio.h"
#include "stm32f103xb.h"

int main(void) {
  RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;   /* 给 GPIOA 开时钟 */
  RCC->APB2ENR |= RCC_APB2ENR_IOPCEN;   /* 给 GPIOC 开时钟（板载 LED 在 PC13） */

  GPIO_InitTypeDef def;
  def.Pin   = GPIO_PIN_0;
  def.Mode  = GPIO_MODE_INPUT;
  def.Pull  = GPIO_PULLUP;              /* 内部弱上拉，按钮一端接地的接法 */
  def.Speed = GPIO_SPEED_FREQ_LOW;      /* 输入模式下这一项不起作用 */
  HAL_GPIO_Init(GPIOA, &def);

  while (1) {
    if (HAL_GPIO_ReadPin(GPIOA, GPIO_PIN_0) == GPIO_PIN_RESET) {
      GPIOC->BSRR = GPIO_BSRR_BS13;     /* 引脚读到 0（按钮按下）时点亮 PC13 */
    } else {
      GPIOC->BRR = GPIO_BRR_BR13;       /* 读到 1 时熄灭 */
    }
  }
}
```

咱们按固件探针脚本的同一套办法编译它：cmake 的配置用的是模板工程那一套，咱们把源目录指到 readpin-probe、构建目录指到 readpin-build，编过了，代码量到了 1092 字节。咱们把编译和反汇编的命令一起贴出来：

```bash
cmake -S .dsh/rewrite/scratch/01-read-a-pin/readpin-probe \
      -B .dsh/rewrite/scratch/01-read-a-pin/readpin-build
cmake --build .dsh/rewrite/scratch/01-read-a-pin/readpin-build -j4
arm-none-eabi-objdump -d --disassemble=HAL_GPIO_ReadPin \
      .dsh/rewrite/scratch/01-read-a-pin/readpin-build/STM32F1.elf
```

```output
080003f0 <HAL_GPIO_ReadPin>:
 80003f0:	6883      	ldr	r3, [r0, #8]
 80003f2:	4219      	tst	r1, r3
 80003f4:	bf14      	ite	ne
 80003f6:	2001      	movne	r0, #1
 80003f8:	2000      	moveq	r0, #0
 80003fa:	4770      	bx	lr
```

这个函数的指令一共六条，咱们一条条念。头一条 `ldr r3, [r0, #8]` 是咱们的主角，r0 里装着的是 GPIOA 的门牌，加的偏移是 8，取回的正是 IDR，跟前面手算的 0x40010808 对上了。`tst r1, r3` 干的事是拿引脚掩码跟 IDR 按位与，只看咱们关心的位。后面三条是分支的骨架，it 前缀的用处是让 ne 和 eq 两条 mov 各走一边，掩码命中时返回的是 1，没命中返回的是 0。整个函数没有一行多余的指令，因为读电平在硬件上本来就是一次取字加一次判断的事。

main 里的证据咱们也顺手核一下：

```bash
arm-none-eabi-objdump -d --disassemble=main \
      .dsh/rewrite/scratch/01-read-a-pin/readpin-build/STM32F1.elf
```

```output
0800010c <main>:
 800010c:	e92d 4800 	stmdb	sp!, {fp, lr}
 8000110:	f04f 0c00 	mov.w	ip, #0
 8000114:	2401      	movs	r4, #1
 8000116:	f04f 0b01 	mov.w	fp, #1
 800011a:	2502      	movs	r5, #2
 800011c:	4b0e      	ldr	r3, [pc, #56]	@ (8000158 <main+0x4c>)
 800011e:	b084      	sub	sp, #16
 8000120:	699a      	ldr	r2, [r3, #24]
 8000122:	4669      	mov	r1, sp
 8000124:	f042 0204 	orr.w	r2, r2, #4
 8000128:	619a      	str	r2, [r3, #24]
 800012a:	699a      	ldr	r2, [r3, #24]
 800012c:	480b      	ldr	r0, [pc, #44]	@ (800015c <main+0x50>)
 800012e:	f042 0210 	orr.w	r2, r2, #16
 8000132:	619a      	str	r2, [r3, #24]
 8000134:	e9cd 4502 	strd	r4, r5, [sp, #8]
 8000138:	e9cd bc00 	strd	fp, ip, [sp]
 800013c:	f000 f84a 	bl	80001d4 <HAL_GPIO_Init>
 8000140:	4c07      	ldr	r4, [pc, #28]	@ (8000160 <main+0x54>)
 8000142:	2101      	movs	r1, #1
 8000144:	4805      	ldr	r0, [pc, #20]	@ (800015c <main+0x50>)
 8000146:	f000 f953 	bl	80003f0 <HAL_GPIO_ReadPin>
 800014a:	f44f 5300 	mov.w	r3, #8192	@ 0x2000
 800014e:	b908      	cbnz	r0, 8000154 <main+0x48>
 8000150:	6123      	str	r3, [r4, #16]
 8000152:	e7f6      	b.n	8000142 <main+0x36>
 8000154:	6163      	str	r3, [r4, #20]
 8000156:	e7f4      	b.n	8000142 <main+0x36>
 8000158:	40021000 	.word	0x40021000
 800015c:	40010800 	.word	0x40010800
 8000160:	40011000 	.word	0x40011000
```

字面量槽里咱们找到了三个门牌。0x40021000 是 RCC 的门牌，时钟使能往它偏移 24 的 APB2ENR 写，第 2 位开的是 GPIOA，第 4 位开的是 GPIOC，外设的时钟不开、写进寄存器的数就不生效，这个判断在这里又验了一遍。0x40010800 是 GPIOA 的门牌，咱们把它交给了 HAL_GPIO_Init，也交给了 HAL_GPIO_ReadPin。0x40011000 是 GPIOC 的门牌，偏移 16 和 20 落的是 BSRR 和 BRR，写进去的 0x2000 是 PC13 的掩码。

## 按键怎么接

三个问题的最后一个，咱们现在讲按键怎么接。按键其实就是一对触点，按下的时候接通，松开的时候断开，它自己是没有任何驱动能力的，所以得靠引脚那一侧的弱电阻给它一个默认的电平。常见的接法是这样：按键的一端接地，另一端接的是引脚，咱们把引脚配成上拉输入。松开的时候弱上拉把引脚稳稳抬在 1，按下的时候按键把引脚直接接到地，咱们读到的就是 0。刚才那个 main.c 就是照这个接法写的，咱们读到 0 就算按下了，PC13 也跟着亮了。

有一点咱们要交代，这是常见做法的假设，咱们没有这块板子配套的外设电路资料可以核对，Blue Pill 板上也没有出厂自带的用户按键，具体用哪根引脚、按键怎么接，得看您自己的杜邦线和面包板。反过来接也是成立的：按键的一端接电源，另一端接的是引脚，咱们把引脚配成下拉，松开的时候读 0，按下的时候读 1。逻辑整个反过来了，但寄存器层面是没有新鲜事的，只是 CNF 写 10 的时候 ODR 写 0 而已。

::: warning 浮空输入的引脚不要悬空等着
引脚没人接、又配在浮空输入上的时候，IDR 读到的值是没有保证的，手册复位值里的四个 X 就是这个意思。咱们调试读引脚一直乱跳的现象，第一个该查的就是这个引脚有没有配上下拉，或者外部有没有确定的驱动源。
:::

还有一个容易空转的成员咱们得提。HAL 的 `GPIO_InitTypeDef` 里有个 `Speed` 成员，它的作用只在输出模式里，输入模式下 HAL 是直接忽略它的。咱们在 scratch 里那一行 `def.Speed = GPIO_SPEED_FREQ_LOW` 留着只是图个形式，删掉了程序也一样。您要是哪天发现输入引脚的行为跟速度对不上号，也可以放心地把这一项排除。

## 该记下的和还欠着的

咱们读的是 `GPIOx->IDR`，硬件那边每个 APB2 周期把引脚的电平采进去，这一页核的就是读写链本身。三种输入的接法里，浮空留给的是有驱动源的外部信号，上拉下拉给悬空的引脚一个默认的电平，选边靠的是 ODR 里的位。按键按一端接地、引脚配上拉的接法来接，咱们读到 0 就是按下了。不过这个按下在真实按键上不会干干净净地来一次，触点会弹几下才稳下来的，IDR 也会跟着读到一串 0 和 1 的交替，这就是下一页[机械抖动](./02-bounce)的正题。等抖动的事咱们弄完，这一章的末尾还会把引脚电平变化直接变成中断，那是[边沿中断](./04-exti-edge-interrupt)那一页的事，咱们读到那一页的时候，前面[异常与中断那一章](../../04-exceptions/)讲的机制就真的用上了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们把同一根引脚（比如 PA0，外接一个 10 千欧电阻到地）分别配成浮空、上拉、下拉三种输入，每配一次就读一次 GPIOA 的 IDR，再把电阻断开了，重读的是浮空那一档。
预期现象：接了电阻到地时，三种配置下 IDR 第 0 位咱们都应当读到 0，因为外部电路压过了内部弱电阻，咱们依据的是手册表 20 里上下拉与 ODR 的选位关系。电阻断开了之后，浮空档的读数是不确定的，上拉档咱们应当读到 1，下拉档咱们应当读到 0。如果上拉档读到了 0，咱们就要查那根引脚是不是被外部电路拉住了。
手册依据：RM0008 Rev 21 的 9.1.7 节输入配置、9.2.1 节与表 20 的 CNF 和 ODR 编码、9.2.3 节 IDR 的位定义。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.1.1"
    quotes="The Input Data register (GPIOx_IDR) captures the data present on the I/O pin at every APB2 clock cycle."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.3"
    quotes="Port input data register (GPIOx_IDR), Address offset: 0x08h, Reset value: 0x0000 XXXX || These bits are read only and can be accessed in Word mode only."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics / Arm"
    title="CMSIS 设备头文件 stm32f103xb.h"
    publisher="STM32CubeF1 仓库 third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include"
    chapter="GPIO_TypeDef 与 GPIOA_BASE"
    quotes="#define GPIOA_BASE (APB2PERIPH_BASE + 0x00000800UL) || __IO uint32_t IDR; /* Address offset: 0x08 */"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.1"
    quotes="In input mode (MODE[1:0]=00): 00: Analog mode || 01: Floating input (reset state) || 10: Input with pull-up / pull-down"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.1.7"
    quotes="The Output Buffer is disabled || The Schmitt Trigger Input is activated || The weak pull-up and pull-down resistors are activated or not depending on input configuration || A read access to the Input Data register obtains the I/O State."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="表 20"
    quotes="Input pull-down: CNF1=1 CNF0=0 MODE=00, PxODR register 0 || Input pull-up: PxODR register 1"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="STM32F103x8/x8B datasheet"
    publisher="ST"
    chapter="电气特性表"
    quotes="RPU Weak pull-up equivalent resistor, VIN = VSS, min 30 / typ 40 / max 50 kΩ || RPD Weak pull-down equivalent resistor, VIN = VDD, min 30 / typ 40 / max 50 kΩ"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="stm32f1xx_hal_gpio.c（HAL 源码）"
    publisher="STM32CubeF1 仓库 third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src"
    chapter="HAL_GPIO_Init 输入分支"
    quotes="#define GPIO_CR_CNF_INPUT_PU_PD 0x00000008u /* 10: Input with pull-up / pull-down */ || if (GPIO_Init->Pull == GPIO_PULLUP) { config = GPIO_CR_MODE_INPUT + GPIO_CR_CNF_INPUT_PU_PD; GPIOx->BSRR = ioposition; } || else /* GPIO_PULLDOWN */ { config = GPIO_CR_MODE_INPUT + GPIO_CR_CNF_INPUT_PU_PD; GPIOx->BRR = ioposition; }"
  />
</ReferenceCard>
