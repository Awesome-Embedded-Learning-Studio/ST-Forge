---
title: 引脚里面的电路
description: 灯亮靠引脚拉电压，咱们这一页就钻进引脚里面，认清两只输出管子、施密特触发器、上下拉弱电阻和保护二极管这四个部件，弄明白推挽和开漏差在哪、F1 的上下拉为什么由输出数据寄存器选边，最后咱们拿一个真跑的 Python 小程序，把 CRL 寄存器按四位一组分开对回手册的位表。
chapter: 8
order: 2
tags:
  - blue-pill
  - gpio
difficulty: intermediate
---

# 引脚里面的电路

上一页咱们看着板载 LED 的电路算了限流电阻，最后留了一个问题：[PC13](./01-led-circuit) 那个引脚输出高电平的时候，里面是什么东西把电压顶上去的？咱们这一页就钻进引脚内部去看。看完您能答出四件事：一只引脚里住了哪些部件，推挽和开漏的输出差在哪，上拉和下拉电阻是谁在什么时候接进去的，还有从引脚进来的信号要过几道关才落到输入数据寄存器里，让咱们读到。

## 一只引脚里住了哪些部件

咱们翻开 RM0008 参考手册（ST 给 STM32F10x 系列写的参考手册，咱们这一章查寄存器就靠它），它给每种配置都配了一张内部结构图，咱们把这几张图对到一起，就能数出一只引脚里反反复复出现的四个部件。头一个部件是管输出的驱动器，它的身子是两只场效应管，接到电源的叫 P-MOS，接地的叫 N-MOS，引脚输出什么电平全由它们俩干活。第二个是管输入的驱动器，它的主体是一个施密特触发器，咱们可以把它想成引脚里的整流员，把引脚上歪歪扭扭的电压整成干净的 0 和 1 再往里送。保护二极管也备了两只，一只接电源、一只接地，咱们要是给引脚加了个冲出正常范围的电压，它们就把电流引走了。最后一对是弱上拉和弱下拉的电阻，输入的时候咱们可以让其中一个接进去，把悬空的引脚轻轻拽到一个确定的电平上<RefLink id="1" preview="RM0008 Rev 21, 9.1.7 与 9.1.8 的图 15、图 16：保护二极管、TTL 施密特触发器、输入/输出驱动器、弱上拉下拉" />。

这些部件不是同时干活的。芯片里还有一位负责调度的角色，也就是咱们[下一页](./03-configuration-registers)要细讲的配置寄存器。它决定输出驱动器的开关，也决定弱电阻的去留。咱们这一页把每个部件各自的脾气认清楚，调度的事下一页再讲。

## 推挽和开漏差在哪

输出配置的时候，咱们写进输出数据寄存器的值会送到引脚上，手册把两种输出的路子写得很干脆，咱们原样搬过来给您看。推挽模式是：输出寄存器里的 0 激活 N-MOS，寄存器里的 1 激活 P-MOS。开漏模式是：输出寄存器里的 0 激活 N-MOS，而 1 让引脚悬在那里（高阻态），而 P-MOS 永远不会被激活<RefLink id="2" preview="RM0008 Rev 21, 9.1.8 Output configuration：Push-Pull 与 Open-Drain 两种模式下两只管子的动作" />。

两只管子一个接电源一个接地，推挽这个名字正是从这儿来的：咱们写 1 的时候，上头的 P-MOS 把引脚往电源推，写 0 的时候，下头的 N-MOS 把引脚往地里挽，两个方向的力都有人出，所以高低电平都硬。开漏就只剩下面的 N-MOS 一个人干活，它能有力地把引脚拉到低电平，可咱们写 1 的时候它撒手不管，引脚就悬空了。悬空的引脚没有确定的电压，咱们想让开漏输出高电平，就得在引脚的外头自己接一只上拉电阻。板载 LED 的接法正好用得上这个知识：上一页[算过板载 LED 的电路](./01-led-circuit)，灯的高电平一头接着电源，引脚往低处一挽就能把它点亮了，其实跟开漏输出配外接上拉是同一副骨架。

下面的图把推挽输出的两只管子画了出来，咱们能看见输出控制块盯着输出寄存器的值，管着哪只管子的通断：

```mermaid
flowchart TB
    ODR["输出数据寄存器 ODR 的某一位"] --> CTRL["输出控制"]
    CTRL -->|"写 1 时导通"| PMOS["P-MOS 上管"]
    CTRL -->|"写 0 时导通"| NMOS["N-MOS 下管"]
    PMOS -->|"接电源"| NODE["I/O 引脚"]
    NMOS -->|"接地"| NODE
    NODE --> LED["外接的 LED 与限流电阻"]
```

咱们平时点灯、拉片选线，用的多半是推挽，因为它两头都驱动得了，咱们不用再操心引脚悬不悬空。开漏留给别的场合。一种场合是引脚电平和咱们不一样的电路，咱们把上拉接到哪个电源上，高电平就是哪家的电压。另一种场合是多个设备共用一根线的总线，比如后面讲 I2C 的那一章会遇到的，谁都能把线给拉低了，而谁都不硬推高电平，线上的电平由外接电阻说了算。

## 上拉和下拉是谁在选边

输入配置的时候，输出驱动器整个关掉了，引脚上有没有可靠的电压就看外面了。外面要是也没接东西的话，引脚就悬空了，咱们读回来的值一会儿 0 一会儿 1。手册给每个引脚都备了一对内部弱上拉和弱下拉电阻，咱们配输入的时候可以接进去一个，让悬空的引脚有个归宿<RefLink id="3" preview="RM0008 Rev 21, 9.1.1：所有 GPIO 引脚都有内部弱上拉与弱下拉，输入配置时可激活" />。

这里有一处 STM32F1 系列特有的设计，咱们得特别圈出来，因为拿后来的型号的经验套它会想不通。咱们要接哪一只弱电阻，芯片是靠输出数据寄存器的对应位来选的：手册的端口位配置表里写明，输入下拉对应的 PxODR 位是 0，输入上拉对应的 PxODR 位是 1（位表里写的 PxODR，就是这一组引脚自己的输出数据寄存器，Px 是端口 x 的占位写法）<RefLink id="4" preview="RM0008 Rev 21, Table 20：Input pull-down 对应 PxODR=0，Input pull-up 对应 PxODR=1" />。所以输出数据寄存器在输入模式下并不闲置，它兼任了上下拉的选择开关，咱们配上拉还是下拉，动的就是它的位。

与之配套的还有一条更要紧：上下拉的弱电阻只在输入模式下起作用。手册在输出配置和复用功能配置的小节里都写明了，弱上拉和弱下拉电阻在输出模式下是被禁用的<RefLink id="5" preview="RM0008 Rev 21, 9.1.8 与 9.1.9：The weak pull-up and pull-down resistors are disabled" />。所以咱们要是把引脚配成了输出，同时在初始化结构体里填了 Pull 字段，那个字段就落空了。这事儿 HAL（咱们一直在用的 ST 硬件抽象层固件库）的源码自己就能作证，咱们把 F1 版 HAL 里 GPIO_Init 的分支挑出两段给您看：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh path Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_gpio.c
grep -n -A 4 "case GPIO_MODE_OUTPUT_PP" \
  third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_gpio.c
grep -n -A 30 "case GPIO_MODE_INPUT:" \
  third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_gpio.c
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_gpio.c
211:        case GPIO_MODE_OUTPUT_PP:
212-          /* Check the GPIO speed parameter */
213-          assert_param(IS_GPIO_SPEED(GPIO_Init->Speed));
214-          config = GPIO_Init->Speed + GPIO_CR_CNF_GP_OUTPUT_PP;
215-          break;
239:        case GPIO_MODE_INPUT:
240-        case GPIO_MODE_IT_RISING:
241-        case GPIO_MODE_IT_FALLING:
242-        case GPIO_MODE_IT_RISING_FALLING:
243-        case GPIO_MODE_EVT_RISING:
244-        case GPIO_MODE_EVT_FALLING:
245-        case GPIO_MODE_EVT_RISING_FALLING:
246-          /* Check the GPIO pull parameter */
247-          assert_param(IS_GPIO_PULL(GPIO_Init->Pull));
248-          if (GPIO_Init->Pull == GPIO_NOPULL)
249-          {
250-            config = GPIO_CR_MODE_INPUT + GPIO_CR_CNF_INPUT_FLOATING;
251-          }
252-          else if (GPIO_Init->Pull == GPIO_PULLUP)
253-          {
254-            config = GPIO_CR_MODE_INPUT + GPIO_CR_CNF_INPUT_PU_PD;
255-
256-            /* Set the corresponding ODR bit */
257-            GPIOx->BSRR = ioposition;
258-          }
259-          else /* GPIO_PULLDOWN */
260-          {
261-            config = GPIO_CR_MODE_INPUT + GPIO_CR_CNF_INPUT_PU_PD;
262-
263-            /* Reset the corresponding ODR bit */
264-            GPIOx->BRR = ioposition;
265-          }
266-          break;
267-
268-        /* If we are configuring the pin in INPUT analog mode */
269-        case GPIO_MODE_ANALOG:
```

咱们对着这两段看，输出推挽那个分支里 HAL 只读了 Speed，Pull 这个字段它是碰都不碰的。输入的分支里才读 Pull，而且 HAL 选上拉和选下拉的动作，其实就是往置位寄存器 BSRR 或者复位寄存器 BRR 里写引脚号，去改输出数据寄存器的那个位，跟手册的选边规则一字不差。笔者头一回用 F1 的时候，照着后来型号的写法在输出配置里也填了上拉，还纳闷怎么不起作用，而这事的根子就在这儿。

::: warning
咱们在 F103 上，上下拉的弱电阻只在输入的模式下有效，而且咱们选上拉还是下拉，靠的是输出数据寄存器的那个位。咱们把引脚配成输出之后再写 Pull 字段，它是不会给引脚接上任何电阻的。别的芯片有专门的上下拉寄存器，而那个寄存器跟输出数据寄存器无关，这样的经验搬到 F103 上就不成立了。
:::

## 输入信号要过几道关

引脚外面的信号进来，要落到咱们能读的寄存器里，中间要过一道道的关。信号头一站过的是保护二极管的岗，电压正常的时候它就直通，冲出范围就被它们引走了。接着信号进的是施密特触发器，它把缓慢变化的、带着抖动的电压整成非 0 即 1 的干净电平。最后这个干净的值被采样进输入数据寄存器 IDR，手册写明了采样每个 APB2 时钟周期做一次，咱们读 IDR 拿到的就是引脚当前的状态<RefLink id="6" preview="RM0008 Rev 21, 9.1.7：施密特触发器激活，引脚电平每个 APB2 时钟周期采样进输入数据寄存器" />。

咱们顺着信号的去路走一遍，就能想明白几件事了。输入模式下的引脚还在往里看，咱们读 IDR 就能拿到按键、传感器的电平，后面讲外部中断的那一章（[边沿触发的外部中断](../02-gpio-input-and-button/04-exti-edge-interrupt)），中断检测走的也是同样的采样路。输出模式下的引脚同样在往里看，手册写明开漏模式下咱们读输入数据寄存器 IDR 得到的是引脚实际状态，推挽模式下读输出数据寄存器 ODR 得到的则是最后写进去的值<RefLink id="7" preview="RM0008 Rev 21, 9.1.8：开漏模式读输入数据寄存器得引脚状态，推挽模式读输出数据寄存器得最后写入的值" />。还有一条路是根本不走的：咱们把引脚配成模拟模式时，施密特触发器是整个断电的，读 IDR 永远得到的都是 0，引脚上的电压原样送进片内外设，这是给后面讲模数转换那章留的口子<RefLink id="8" preview="RM0008 Rev 21, 9.1.10：模拟配置下施密特触发器断电，读输入数据寄存器恒为 0" />。

开发板上这一路是可以亲眼看一看的，咱们把读 IDR 的实验留在这里。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：把 PC13 配成浮空输入之后，咱们反复读 GPIOC 的输入数据寄存器，地址是 0x40011008。
预期现象：咱们读回来的值应当随着引脚上接的电平变，悬空的时候 0 和 1 都可能出现，理由是手册里每个 APB2 周期采样一次的说法。
手册依据：RM0008 Rev 21 的 9.2.3 节，里面写着输入数据寄存器的偏移 0x08，只有低 16 位是有效的。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 把 CRL 按四位一组分开看

这些配置最终都落进配置寄存器的格子里，咱们在这里跟它见一面，下一页再细讲每个位怎么填。每只引脚在寄存器里占的是四个位，低两位的名字叫 MODE，它管的是输入还是输出、输出最快多快。高两位的名字叫 CNF，它管的是推挽、开漏、上拉下拉这些具体的形态。0 到 7 号引脚的配置住在一个叫 CRL 的寄存器里，每四位按从低到高的顺序排，引脚 0 占最低的四位<RefLink id="9" preview="RM0008 Rev 21, 9.2.1：CRL 地址偏移 0x00，复位值 0x4444 4444，每引脚占 CNF[1:0] 加 MODE[1:0] 四位" />。

这个布局咱们光看字面不如动手分一遍。咱们写了个十来行的 Python 小程序，把 CRL 的复位值按四位一组分开，再对回手册的位表，程序的文件放在 `.dsh/rewrite/scratch/02-pin-inner-structure/crl_decode.py`，原样贴给您：

```python
# 把 GPIOA_CRL 的复位值 0x4444 4444 按四位一组分开，每组对回手册的位表
value = 0x44444444
print(f"CRL = 0x{value:08X}")
for pin in range(8):
    # 第 y 号引脚占 CRL 的第 4*y 到 4*y+3 位，低两位是 MODE，高两位是 CNF
    nibble = (value >> (4 * pin)) & 0xF
    mode = nibble & 0x3
    cnf = (nibble >> 2) & 0x3
    print(f"引脚{pin}: 四位=0x{nibble:X}  MODE={mode:02b}  CNF={cnf:02b}")
```

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-pin-inner-structure
python3 crl_decode.py
```

```output
CRL = 0x44444444
引脚0: 四位=0x4  MODE=00  CNF=01
引脚1: 四位=0x4  MODE=00  CNF=01
引脚2: 四位=0x4  MODE=00  CNF=01
引脚3: 四位=0x4  MODE=00  CNF=01
引脚4: 四位=0x4  MODE=00  CNF=01
引脚5: 四位=0x4  MODE=00  CNF=01
引脚6: 四位=0x4  MODE=00  CNF=01
引脚7: 四位=0x4  MODE=00  CNF=01
```

咱们把输出的八行跟手册的位表对过去，每行都是 MODE 等于 00、CNF 等于 01 的组合。咱们对着位表查，MODE 00 是输入的模式，输入模式下的 CNF 01 是浮空输入。所以复位值 0x4444 4444 的意思咱们现在能读懂了：上电那一刻全部引脚都是不输出、不上拉、也不下拉的浮空输入，芯片把这个最安全的姿态留给咱们<RefLink id="10" preview="RM0008 Rev 21, 9.1.1：复位后复用功能未激活，IO 口配置为浮空输入（CNF=01b，MODE=00b）" />。上一页算过电路的那个 PC13，就是从浮空输入这个起点出发的，被 HAL 一路改成推挽输出的，改动的每一步落在哪个寄存器上，[下一页](./03-configuration-registers)拿真固件的反汇编带您逐位对。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.7 图 15, 9.1.8 图 16"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.8"
    quotes="Push-Pull Mode: A “0” in the Output register activates the N-MOS while a “1” in the Output register activates the P-MOS || Open Drain Mode: A “0” in the Output register activates the N-MOS while a “1” in the Output register leaves the port in Hi-Z (the P-MOS is never activated)"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.1"
    quotes="All GPIO pins have an internal weak pull-up and weak pull-down that can be activated or not when configured as input."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="Table 20 (9.1)"
    quotes="Input pull-down: PxODR register = 0 || Input pull-up: PxODR register = 1"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.8, 9.1.9"
    quotes="The weak pull-up and pull-down resistors are disabled."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.7"
    quotes="The Schmitt Trigger Input is activated || The data present on the I/O pin is sampled into the Input Data register every APB2 clock cycle"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.8"
    quotes="A read access to the Input Data register gets the I/O state in open drain mode || A read access to the Output Data register gets the last written value in Push-Pull mode"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.10"
    quotes="The Schmitt Trigger Input is de-activated providing zero consumption for every analog value of the I/O pin || Read access to the Input Data register gets the value “0”."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.2.1"
    quotes="Reset value: 0x4444 4444"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.1"
    quotes="During and just after reset, the alternate functions are not active and the I/O ports are configured in Input Floating mode (CNFx[1:0]=01b, MODEx[1:0]=00b)."
  />
</ReferenceCard>
