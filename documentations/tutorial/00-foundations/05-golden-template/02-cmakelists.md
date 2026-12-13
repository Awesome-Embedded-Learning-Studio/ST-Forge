---
title: CMakeLists：构建、链接、烧录的指令都在这个文件里
description: 逐段读黄金模板的 CMakeLists.txt：交叉编译的身份声明、十个编译选项各干什么、四样明写加五十八个 GLOB 收进来的源文件、让固件瘦到 3 KB 的链接选项，以及 make flash 和 make erase 两个自定义目标。
chapter: 0
order: 2
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# CMakeLists：构建、链接、烧录的指令都在这个文件里

[上一页](./01-files-and-roles)把模板的家底清点完了，结尾留了个指向，因为构建是一切的入口，所以咱们从这里看起。这一页咱们要把 `CMakeLists.txt` 从头到尾读完，读完您要能回答一个问题：敲下 `cmake -B build` 和 `make` 之后发生的每一件事，分别是由文件里的哪几行安排的。笔者数出来的行数是九十七，也把每一行都拿真实的编译输出核对过，下面贴的代码块全是 `project/0_template/CMakeLists.txt` 的原文，您对着自己的仓库翻一遍，翻到的应当处处对得上。

咱们通读下来，这九十七行一共管了五摊事。头一摊声明咱们在给谁编译，第二摊咱们把十个编译选项一条条认一遍，然后第三摊把要编的源文件一份份数清楚，第四摊咱们给链接把选项也定好，末尾还挂着管烧录和擦除的两个自定义目标，咱们把它算成第五摊。下面咱们按这个顺序一段一段读过去。

## 头一段：声明咱们在给谁编译

咱们从身份声明读起：

```cmake
cmake_minimum_required(VERSION 3.16)

set(CMAKE_SYSTEM_NAME      Generic)
set(CMAKE_SYSTEM_PROCESSOR ARM)

set(CMAKE_C_COMPILER       arm-none-eabi-gcc)
set(CMAKE_ASM_COMPILER     arm-none-eabi-gcc)
set(CMAKE_OBJCOPY          arm-none-eabi-objcopy)
set(CMAKE_SIZE             arm-none-eabi-size)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

project(STM32F1
        VERSION 0.0.1
        LANGUAGES C ASM)

set(CMAKE_C_STANDARD 23)
```

咱们读这几行，就是在告诉 CMake：咱们编出来的东西没有操作系统，咱们要它跑在芯片上，开发电脑只是替咱们干活的地方。咱们把 `CMAKE_SYSTEM_NAME` 设成 `Generic`，因为目标平台上什么系统都不带，所以咱们跟着嵌入式编译的惯例这么填。`CMAKE_SYSTEM_PROCESSOR` 写的是 `ARM`。C 和汇编的编译器都指到 `arm-none-eabi-gcc`，它是 GCC 面向裸机 ARM 的版本，编出来的程序在芯片上跑，您把它拿到电脑上却跑不起来。`objcopy` 和 `size` 两个工具咱们也顺手登记了：`objcopy` 待会儿从 ELF 里剥出 `.bin`（ELF 是带符号和段信息的可执行文件格式，链接的直接产物），`size` 替咱们把固件尺寸表打印出来。

旁边那行 `CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY` 管的是 CMake 的试探动作。咱们配置的时候会看见 CMake 拿一个小程序试试编译器好不好使，可编出来的程序咱们没法在电脑上运行，这一步试跑对咱们来说必然失败。有了这一行，咱们就让 CMake 只把试探编成静态库，不试跑了。这行的来路咱们也交代一下：它属于 CMake 对交叉编译的标准处理办法，不写的话配置阶段直接报错，笔者头一回配交叉工程就在这里卡过一下。

咱们接着看 `project(STM32F1 ...)`，咱们在它这里给工程起名叫 `STM32F1`，后面编出来的 `STM32F1.elf`、`STM32F1.bin`、`STM32F1.map` 都跟着这个名字走。您以后复制模板开新工程，改的就是这一行，改完也就把产物名一起换了。

## 编译选项：每个开关都有一份工作

```cmake
add_compile_options(
    -mcpu=cortex-m3
    -mthumb
    -O2
    -Wall
    -Wextra
    -Wno-missing-field-initializers
    -ffunction-sections
    -fdata-sections
    -DUSE_HAL_DRIVER
    -DSTM32F103xB
)
```

`-mcpu=cortex-m3 -mthumb` 这对搭档咱们在[处理器站](../../02-processor/)已经见过面了，它们把目标内核和指令集定了下来，咱们就不重复了。真正的新面孔在后面，咱们一个个认。

接着咱们认 `-DUSE_HAL_DRIVER` 和 `-DSTM32F103xB` 两个预定义宏，HAL 选边靠的就是它们。咱们去 CMSIS 的设备头文件 `stm32f1xx.h` 里翻，翻到第 253 行的 `#if defined (USE_HAL_DRIVER)`，条件成立时它包进的是 HAL 的总头文件 `stm32f1xx_hal.h`，咱们再翻到 `stm32f1xx_hal.h`，咱们在第 29 行看到它把配置头文件 `stm32f1xx_hal_conf.h` 带进来。没定义这个宏的话，HAL 在咱们这里连门都进不来。同一份头文件的第 71 行把 `STM32F103C8`、`STM32F103CB` 这批芯片都归在 `STM32F103xB` 名下，咱们这块 C8 就在其中。HAL 里一堆按型号分支的代码，靠这个宏就能选中 C8 的定义。启动文件名里的 `f103xb` 后缀跟它是配好的一对，选错了向量表就跟芯片对不上。

`-O2` 定的是优化级别，`-Wall -Wextra` 把两组常用的警告打开。环境篇讲调试的地方提过 `-O0 -g3`，它是调试时的临时构型，正式编译走的就是这里的 `-O2`。`-Wno-missing-field-initializers` 压掉的是“结构体少初始化了几个字段”的提醒。这个选项笔者专门实测过：把它删掉再全量编译一遍，咱们数下来的警告还是原来的四条 HAL 的 unused parameter，也没有多出一条新的，因为 HAL 里 `= {0}` 的写法编译器本来就豁免。咱们留着它算个保险，防着咱们自己哪天写出只初始化一半的结构体。

咱们用 `-ffunction-sections -fdata-sections` 让每个函数、每个数据各占一个独立的段。咱们单看这一步看不出好处，因为它是给链接阶段的清理工做的准备，咱们到链接的时候让链接器顺着引用清点，没人用的函数就能整个扔掉，省下多少空间咱们到[编译链路那一页](./06-build-chain)拿真数字算给您看。

## 源文件从哪来：明写四样，GLOB 再收五十八

源文件的来路咱们分成两部分看，取路径的几行在这儿：

```cmake
set(STM32F1_ROOT ${CMAKE_SOURCE_DIR}/../../third_party/STM32CubeF1/Drivers)
set(CMSIS_TMPL   ${STM32F1_ROOT}/CMSIS/Device/ST/STM32F1xx/Source/Templates)

file(GLOB HAL_SRC
    ${STM32F1_ROOT}/STM32F1xx_HAL_Driver/Src/*.c
)

list(FILTER HAL_SRC EXCLUDE REGEX ".*_template\\.c$")
```

上一页咱们讲过它的住处：仓库级的 `third_party/STM32CubeF1` 子模块，这里的 `../../third_party/...` 就是从工程目录往外跳两级去取它的路径。`file(GLOB ...)` 把 HAL 的 `Src` 目录下所有 `.c` 收进一个列表，笔者数过，数出来的是六十一个。`list(FILTER ... EXCLUDE ...)` 又把三个 `_template` 结尾的官方样本过滤掉，剩下的五十八个咱们让它们全部参与编译。您别被这个数吓到，它们中的大部分最后会被链接器扔掉，真尺寸咱们到[编译链路那一页](./06-build-chain)再逐列兑现。

HAL 这五十八个咱们收进来之后，还有明写的四样：

```cmake
add_executable(${PROJECT_NAME}.elf
    main.c
    firmware/system.c
    ${CMSIS_TMPL}/system_stm32f1xx.c
    ${CMSIS_TMPL}/gcc/startup_stm32f103xb.s
    ${HAL_SRC})

target_include_directories(${PROJECT_NAME}.elf PRIVATE
    ${CMAKE_SOURCE_DIR}/firmware                                          # stm32f1xx_hal_conf.h
    ${STM32F1_ROOT}/CMSIS/Include
    ${STM32F1_ROOT}/CMSIS/Device/ST/STM32F1xx/Include
    ${STM32F1_ROOT}/STM32F1xx_HAL_Driver/Inc
)
```

`add_executable` 点的名咱们数下来一共五项：咱们自己写的 `main.c` 和 `firmware/system.c`，从子模块取来的 `system_stm32f1xx.c` 和启动文件 `startup_stm32f103xb.s`，再加上刚才 GLOB 收进来的五十八个。`target_include_directories` 补的是头文件的搜索路径，四个目录咱们挨个认：模板自己的 `stm32f1xx_hal_conf.h` 就靠 `firmware/` 找得到，这个说明就写在头一行的注释里，剩下三行指向子模块里的 CMSIS 和 HAL 头文件。

## 链接选项：固件瘦身的几道工序

这一段的每一行都有来路，咱们顺着读：

```cmake
target_link_options(${PROJECT_NAME}.elf PRIVATE
    -mcpu=cortex-m3
    -mthumb
    -flto
    -T${CMAKE_SOURCE_DIR}/firmware/STM32F103C8TX_FLASH.ld
    -nostartfiles
    -specs=nano.specs
    -specs=nosys.specs
    -Wl,--gc-sections
    -Wl,-Map=${PROJECT_NAME}.map
)
```

`-T` 后面跟的就是链接脚本，咱们把内存布局交给它来分配，程序在芯片里住哪块地址，全看它怎么画，[下一页](./03-linker-script)咱们专门读它。

`-nostartfiles` 不让编译器塞自带的启动文件，启动代码咱们用 ST 官方的启动文件 `startup_stm32f103xb.s`，它就是上面明写的四样之一。`-specs=nano.specs` 换的是精简版 C 库（newlib 的 nano 变体），标准版在裸机上太占地方，nano 版就砍掉了用不着的部分。

`-specs=nosys.specs` 替咱们告诉 C 库，咱们这个程序没有操作系统，咱们就让系统调用全部换成空桩。空桩是什么呢，就是一个空的函数体，咱们调它进来，它就直接给咱们返回，什么都不做。为什么要这个呢，因为 C 库里的 `open`、`read` 这类文件操作咱们在裸机上没有东西可调，nosys 就替咱们把这些调用换成这样的空函数。

`firmware/system.c` 末尾还有一个空的 `_init` 函数，它是给 C 库的初始化钩子准备的落点。初始化钩子是 C 库启动流程里预留的一个调用点，启动到那一步它就去调咱们提供的 `_init`，哪怕这个函数什么都不做。链接的时候得有这么个符号在场，咱们缺了它链接就报未定义。讲公共底座与 main.c 的那一页咱们再会它一次。

`-flto` 做的是跨文件优化，链接的时候把所有编译单元放在一起再看一遍。`-Wl,--gc-sections` 让链接器把没人引用的段全部扔掉，`-Wl,` 前缀的意思是把它转交给链接器。前面 `-ffunction-sections -fdata-sections` 准备好的独立段，咱们让链接器在这里逐个清点。咱们把五十八个 HAL 源文件编进来、固件却只有 3 KB 出头，您从这里就能看出 `-flto` 和 `--gc-sections` 出力最多。`-Wl,-Map=STM32F1.map` 替咱们产出一份 map 文件，它把每个变量、每个函数落在哪个地址都记了一遍，等于固件的体检报告，[编译链路那一页](./06-build-chain)咱们翻它对数。

## 编译完之后：bin、尺寸表和烧录目标

文件末尾的三段自定义动作，咱们挨个看：

```cmake
add_custom_command(TARGET ${PROJECT_NAME}.elf POST_BUILD
    COMMAND ${CMAKE_OBJCOPY}
            -O binary
            $<TARGET_FILE:${PROJECT_NAME}.elf>
            ${PROJECT_NAME}.bin
    COMMAND ${CMAKE_SIZE}
            --format=berkeley
            $<TARGET_FILE:${PROJECT_NAME}.elf>
    COMMENT "Generating ${PROJECT_NAME}.bin"
)
```

`POST_BUILD` 的意思是每次链接完就自动跑：`objcopy` 从 ELF 里剥出 `.bin`，烧录用的是它，调试用的是带符号的 ELF，两个文件就这样分了工。尺寸表咱们交给 `size` 打印出来，咱们在链接选项里说过固件只有 3 KB 出头，具体的数字咱们到[编译链路那一页](./06-build-chain)再逐列认一遍。

```cmake
add_custom_target(flash
    COMMAND openocd
            -f interface/stlink.cfg
            -f target/stm32f1x.cfg
            -c "program ${PROJECT_NAME}.bin verify reset exit 0x08000000"
    DEPENDS ${PROJECT_NAME}.elf
    COMMENT "Flashing ${PROJECT_NAME}.bin via OpenOCD"
)
```

`make flash` 是烧录的入口，`DEPENDS` 一行就保证了烧录前固件已经编好。真正干活的是 `openocd` 这个工具，它是开源的烧录与调试服务程序，负责把固件经调试器写进芯片：`-f` 指定的 `interface/stlink.cfg` 和 `target/stm32f1x.cfg` 是它的两份配置文件，一份说明调试器怎么接，一份说明这块芯片怎么操作。引号里的 `program` 命令把 `.bin` 写进 0x08000000 起的 Flash，写完咱们让它校验、复位、退出。末尾那个 `0x08000000` 跟链接脚本里 Flash 的起点是同一个数，[下一页](./03-linker-script)咱们就能看到它的出处。烧录的完整链路咱们留给[烧录链路那一页](./07-flash-and-verify)逐段解读。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们插上调试器就能动手）。
要观察什么：咱们在模板目录里跑 `make flash`，盯着 OpenOCD 的输出看。
预期现象：咱们应当看到 `Programming Finished` 和 `Verified OK` 各出现一次，因为咱们给 `program` 带上了 `verify` 关键词，OpenOCD 写完就会替咱们逐字节比对。
手册依据：ST 的 PM0075（STM32F10xxx 嵌入式 Flash 编程手册）讲 F1 的 Flash 按页擦写，咱们把烧录起始地址写成 0x08000000，咱们也拿链接脚本里 Flash 的起点核对过它。
记录：待填的模板，笔者还没把 ST-Link 接到板子上跑过这一步。
:::

```cmake
add_custom_target(erase
    COMMAND openocd
            -f interface/stlink.cfg
            -f target/stm32f1x.cfg
            -c "init; halt; stm32f1x mass_erase 0; exit"
    COMMENT "Erasing STM32 Flash"
)
```

咱们用 `make erase` 把整片 Flash 恢复成全 1 的空白状态，烧录失败想从头来的时候就用得上它。

到这里咱们就把九十七行读完了。咱们回头数一遍，构建、链接、烧录三类指令确实全被咱们读到了同一个文件里，这也是模板敢让您复制起步的底气：这些配置咱们一次配对，咱们后面每个新工程就都能白捡这层底子。[下一页](./03-linker-script)咱们接着读它 `-T` 指过去的链接脚本，看看 Flash 和 SRAM 这两块内存是怎么在一张地图上分完的。
